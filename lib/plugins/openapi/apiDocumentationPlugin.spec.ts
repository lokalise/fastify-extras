import type { FreeformRecord } from '@lokalise/universal-ts-utils/type/FreeformRecord'
import fastify, { type FastifyInstance } from 'fastify'
import {
  createJsonSchemaTransform,
  createJsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import { z } from 'zod'
import {
  type ApiDocumentationPluginOptions,
  apiDocumentationPlugin,
} from './apiDocumentationPlugin.ts'
import { DEFAULT_INTERNAL_MARKER_KEY } from './apiDocumentationTransform.ts'
import { DEFAULT_HIDDEN_ROUTES } from './documentationRouteMatchers.ts'

/**
 * A registry of its own rather than `z.globalRegistry`, so the model
 * assertions below see exactly the schemas this file registers.
 */
const schemaRegistry = z.registry<{ id?: string }>()

const CATEGORY_SCHEMA = z.object({ name: z.string() })
const USER_SCHEMA = z.object({
  id: z.string(),
  email: z.string(),
  category: CATEGORY_SCHEMA,
})
const AUDIT_SCHEMA = z.object({ actor: z.string(), action: z.string() })
const REPORT_SCHEMA = z.object({ reindexedDocuments: z.number() })
const ORPHAN_SCHEMA = z.object({ nothingReferencesThis: z.boolean() })
const TREE_NODE_SCHEMA: z.ZodType = z.object({
  label: z.string(),
  get children() {
    return z.array(TREE_NODE_SCHEMA)
  },
})

schemaRegistry.add(CATEGORY_SCHEMA, { id: 'Category' })
schemaRegistry.add(USER_SCHEMA, { id: 'User' })
schemaRegistry.add(AUDIT_SCHEMA, { id: 'Audit' })
schemaRegistry.add(REPORT_SCHEMA, { id: 'Report' })
schemaRegistry.add(ORPHAN_SCHEMA, { id: 'Orphan' })
schemaRegistry.add(TREE_NODE_SCHEMA, { id: 'TreeNode' })

/**
 * The generated document, in the shape these assertions read it. Looser than
 * `openapi-types`, which describes path items precisely enough that indexing
 * them by operation name would need a narrowing step in every assertion.
 */
type OpenApiDocument = {
  info?: { title?: string }
  paths: Record<string, Record<string, Record<string, unknown> | undefined> | undefined>
  components?: { schemas?: Record<string, unknown> }
}

type DocumentedApp = FastifyInstance & { internalSwagger?: () => unknown }

const publicDocument = (app: DocumentedApp): OpenApiDocument =>
  app.swagger() as unknown as OpenApiDocument

const internalDocument = (app: DocumentedApp): OpenApiDocument | undefined =>
  app.internalSwagger?.() as OpenApiDocument | undefined

const documentedPaths = (document: OpenApiDocument | undefined): string[] =>
  Object.keys(document?.paths ?? {}).sort()

const documentedOperations = (document: OpenApiDocument | undefined, path: string): string[] =>
  Object.keys(document?.paths?.[path] ?? {}).sort()

const modelNames = (document: OpenApiDocument | undefined): string[] =>
  Object.keys(document?.components?.schemas ?? {}).sort()

const buildApp = async (
  options: Partial<ApiDocumentationPluginOptions> = {},
): Promise<DocumentedApp> => {
  const app = fastify()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  await app.register(apiDocumentationPlugin, {
    openapi: { info: { title: 'Users API', version: '1.0.0' } },
    // Opt in here rather than in every block: the option is off by default,
    // and most of what there is to assert lives in the internal document.
    exposeInternalDocumentation: true,
    transform: createJsonSchemaTransform({ schemaRegistry }),
    transformObject: createJsonSchemaTransformObject({ schemaRegistry }),
    logLevel: 'silent',
    ...options,
  })

  const typedApp = app.withTypeProvider<ZodTypeProvider>()

  // Service utility endpoints: no contract, hidden from both documents by
  // the defaults rather than by a flag of their own.
  typedApp.get('/', () => ({ status: 'ok' }))
  typedApp.get('/health', () => ({ status: 'ok' }))
  typedApp.get('/metrics', () => 'metrics')

  // Public contracts.
  typedApp.get(
    '/users/:userId',
    { schema: { params: z.object({ userId: z.string() }), response: { 200: USER_SCHEMA } } },
    () => ({ id: '1', email: 'a@b.c', category: { name: 'admin' } }),
  )
  typedApp.post(
    '/users',
    { schema: { body: USER_SCHEMA, response: { 200: USER_SCHEMA } } },
    () => ({ id: '1', email: 'a@b.c', category: { name: 'admin' } }),
  )
  typedApp.get('/audit', { schema: { response: { 200: AUDIT_SCHEMA } } }, () => ({
    actor: 'a',
    action: 'b',
  }))
  typedApp.get('/tree', { schema: { response: { 200: TREE_NODE_SCHEMA } } }, () => ({
    label: 'root',
    children: [],
  }))

  // Internal contracts: hidden by the route builder.
  typedApp.post(
    '/internal/reindex',
    { schema: { hide: true, body: REPORT_SCHEMA, response: { 200: REPORT_SCHEMA } } },
    () => ({ reindexedDocuments: 1 }),
  )
  typedApp.get(
    '/internal/audit',
    { schema: { hide: true, response: { 200: AUDIT_SCHEMA } } },
    () => ({ actor: 'a', action: 'b' }),
  )

  // Same path as a public GET, hidden by the route builder: the two methods
  // land in different documents.
  typedApp.delete(
    '/users/:userId',
    { schema: { hide: true, params: z.object({ userId: z.string() }) } },
    () => ({ status: 'ok' }),
  )

  await app.ready()

  return app as DocumentedApp
}

const collectRefs = (value: unknown, acc: Set<string>): void => {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, acc)
    return
  }
  if (typeof value !== 'object' || value === null) return

  for (const [key, nested] of Object.entries(value)) {
    if (key === '$ref' && typeof nested === 'string') acc.add(nested)
    else collectRefs(nested, acc)
  }
}

const resolveRef = (document: OpenApiDocument, ref: string): unknown =>
  ref
    .slice('#/'.length)
    .split('/')
    .reduce<unknown>(
      (node, segment) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      document,
    )

const expectNoDanglingRefs = (document: OpenApiDocument | undefined): void => {
  expect(document).toBeDefined()
  const refs = new Set<string>()
  collectRefs(document, refs)

  for (const ref of refs) {
    expect(resolveRef(document as OpenApiDocument, ref), `dangling reference ${ref}`).toBeDefined()
  }
}

describe('apiDocumentationPlugin', () => {
  describe('audience separation', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp()
    })

    afterAll(async () => {
      await app.close()
    })

    it('publishes only the endpoints that are not hidden', () => {
      expect(documentedPaths(publicDocument(app))).toStrictEqual([
        '/audit',
        '/tree',
        '/users',
        '/users/{userId}',
      ])
    })

    it('publishes the hidden endpoints in the internal document, alongside the public ones', () => {
      expect(documentedPaths(internalDocument(app))).toStrictEqual([
        '/audit',
        '/internal/audit',
        '/internal/reindex',
        '/tree',
        '/users',
        '/users/{userId}',
      ])
    })

    it('keeps the service utility endpoints out of both documents', () => {
      const allPaths = [
        ...documentedPaths(publicDocument(app)),
        ...documentedPaths(internalDocument(app)),
      ]

      expect(allPaths).not.toContain('/')
      expect(allPaths).not.toContain('/health')
      expect(allPaths).not.toContain('/metrics')
    })

    it('keeps the documentation routes out of both documents', () => {
      const allPaths = [
        ...documentedPaths(publicDocument(app)),
        ...documentedPaths(internalDocument(app)),
      ]

      expect(allPaths.filter((path) => path.startsWith('/documentation'))).toStrictEqual([])
    })

    it('splits two methods of one path between the documents', () => {
      expect(documentedOperations(publicDocument(app), '/users/{userId}')).toStrictEqual(['get'])
      expect(documentedOperations(internalDocument(app), '/users/{userId}')).toStrictEqual([
        'delete',
        'get',
      ])
    })

    it('marks internal operations in the internal document', () => {
      const document = internalDocument(app)

      expect(document?.paths['/internal/reindex']?.post).toHaveProperty(
        DEFAULT_INTERNAL_MARKER_KEY,
        true,
      )
      expect(document?.paths['/users']?.post).not.toHaveProperty(DEFAULT_INTERNAL_MARKER_KEY)
    })

    it('titles the internal document apart from the public one', () => {
      expect(publicDocument(app).info?.title).toBe('Users API')
      expect(internalDocument(app)?.info?.title).toBe('Users API (internal)')
    })

    it('generating one document does not corrupt the other', () => {
      const internalPaths = documentedPaths(internalDocument(app))
      const publicPaths = documentedPaths(publicDocument(app))

      expect(documentedPaths(internalDocument(app))).toStrictEqual(internalPaths)
      expect(documentedPaths(publicDocument(app))).toStrictEqual(publicPaths)
    })
  })

  describe('model handling', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp()
    })

    afterAll(async () => {
      await app.close()
    })

    it('publishes only the models the public operations reach', () => {
      expect(modelNames(publicDocument(app))).toStrictEqual([
        'Audit',
        'Category',
        'CategoryInput',
        'TreeNode',
        'User',
        'UserInput',
      ])
    })

    it('does not leak the fields of an internal model into the public document', () => {
      expect(JSON.stringify(publicDocument(app))).not.toContain('reindexedDocuments')
    })

    it('keeps a model shared by a public and an internal operation', () => {
      expect(modelNames(publicDocument(app))).toContain('Audit')
      expect(modelNames(internalDocument(app))).toContain('Audit')
    })

    it('publishes the internal-only model in the internal document', () => {
      expect(modelNames(internalDocument(app))).toContain('Report')
    })

    it('drops a registered model no operation references', () => {
      expect(modelNames(publicDocument(app))).not.toContain('Orphan')
      expect(modelNames(internalDocument(app))).not.toContain('Orphan')
    })

    it('keeps only the direction of an input/output pair that is used', () => {
      const models = modelNames(publicDocument(app))

      // `User` is both a request body and a response, `Audit` a response only.
      expect(models).toContain('UserInput')
      expect(models).toContain('User')
      expect(models).not.toContain('AuditInput')
    })

    it('keeps a self-referential model, and its own reference', () => {
      const document = publicDocument(app)

      expect(modelNames(document)).toContain('TreeNode')
      expect(JSON.stringify(document.components?.schemas?.TreeNode)).toContain(
        '#/components/schemas/TreeNode',
      )
    })

    it('leaves no dangling references behind in either document', () => {
      expectNoDanglingRefs(publicDocument(app))
      expectNoDanglingRefs(internalDocument(app))
    })
  })

  describe('pruneUnreferencedComponents: false', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp({ pruneUnreferencedComponents: false })
    })

    afterAll(async () => {
      await app.close()
    })

    it('publishes the whole registry in the public document, internal models included', () => {
      const models = modelNames(publicDocument(app))

      expect(models).toContain('Report')
      expect(models).toContain('Orphan')
      expect(JSON.stringify(publicDocument(app))).toContain('reindexedDocuments')
    })
  })

  describe('tag pruning', () => {
    const buildTaggedApp = async (
      options: Partial<ApiDocumentationPluginOptions> = {},
    ): Promise<DocumentedApp> => {
      const app = fastify()
      app.setValidatorCompiler(validatorCompiler)
      app.setSerializerCompiler(serializerCompiler)

      await app.register(apiDocumentationPlugin, {
        openapi: {
          info: { title: 'Users API', version: '1.0.0' },
          tags: [
            { name: 'Users', description: 'user operations' },
            { name: 'Reports', description: 'never served here' },
          ],
        },
        transform: createJsonSchemaTransform({ schemaRegistry }),
        transformObject: createJsonSchemaTransformObject({ schemaRegistry }),
        logLevel: 'silent',
        ...options,
      })

      app
        .withTypeProvider<ZodTypeProvider>()
        .get('/users', { schema: { tags: ['Users'], response: { 200: USER_SCHEMA } } }, () => ({
          id: '1',
          email: 'a@b.c',
          category: { name: 'admin' },
        }))

      await app.ready()

      return app as DocumentedApp
    }

    const tagNames = (app: DocumentedApp): string[] =>
      ((publicDocument(app) as { tags?: Array<{ name: string }> }).tags ?? [])
        .map((tag) => tag.name)
        .sort()

    it('keeps only the tags the served operations reference', async () => {
      const app = await buildTaggedApp()

      expect(tagNames(app)).toStrictEqual(['Users'])

      await app.close()
    })

    it('keeps the whole tag catalogue when pruning is disabled', async () => {
      const app = await buildTaggedApp({ pruneUnreferencedTags: false })

      expect(tagNames(app)).toStrictEqual(['Reports', 'Users'])

      await app.close()
    })
  })

  describe('serving the references', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp()
    })

    afterAll(async () => {
      await app.close()
    })

    it('serves the public reference', async () => {
      const response = await app.inject().get('/documentation/').end()

      expect(response.statusCode).toBe(200)
      expect(response.headers['content-type']).toContain('text/html')
    })

    it('serves the internal reference', async () => {
      const response = await app.inject().get('/documentation/internal/').end()

      expect(response.statusCode).toBe(200)
      expect(response.headers['content-type']).toContain('text/html')
    })

    it('serves the public document as JSON', async () => {
      const response = await app.inject().get('/documentation/openapi.json').end()

      expect(response.statusCode).toBe(200)
      expect(documentedPaths(response.json<OpenApiDocument>())).not.toContain('/internal/reindex')
    })

    it('serves the internal document as JSON', async () => {
      const response = await app.inject().get('/documentation/internal/openapi.json').end()

      expect(response.statusCode).toBe(200)
      expect(documentedPaths(response.json<OpenApiDocument>())).toContain('/internal/reindex')
    })
  })

  describe('exposeInternalDocumentation: false', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp({ exposeInternalDocumentation: false })
    })

    afterAll(async () => {
      await app.close()
    })

    it('does not build an internal document at all', () => {
      expect(app.internalSwagger).toBeUndefined()
    })

    it('does not serve the internal reference', async () => {
      expect((await app.inject().get('/documentation/internal/').end()).statusCode).toBe(404)
      expect(
        (await app.inject().get('/documentation/internal/openapi.json').end()).statusCode,
      ).toBe(404)
    })

    it('still serves the public reference, with the public document', async () => {
      const response = await app.inject().get('/documentation/openapi.json').end()

      expect(response.statusCode).toBe(200)
      expect(documentedPaths(response.json<OpenApiDocument>())).not.toContain('/internal/reindex')
    })
  })

  describe('exposeInternalDocumentation default', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      // Registered without the option, unlike `buildApp`, which opts in.
      app = fastify()
      await app.register(apiDocumentationPlugin, {
        openapi: { info: { title: 'Users API', version: '1.0.0' } },
        logLevel: 'silent',
      })
      app.get('/internal/reindex', { schema: { hide: true } }, () => ({ status: 'ok' }))
      await app.ready()
    })

    afterAll(async () => {
      await app.close()
    })

    it('leaves the internal reference off until the service asks for it', async () => {
      expect(app.internalSwagger).toBeUndefined()
      expect(
        (await app.inject().get('/documentation/internal/openapi.json').end()).statusCode,
      ).toBe(404)
      expect((await app.inject().get('/documentation/openapi.json').end()).statusCode).toBe(200)
    })
  })

  describe('excluding the documentation from itself', () => {
    /**
     * The reference routes are excluded by url, from the set the reference
     * scopes actually registered, rather than by hiding the `/documentation`
     * prefix. Both keep the documentation out of its own documents; only the
     * exact one leaves the rest of the subtree to the service.
     */
    it('covers every route the two references register', async () => {
      const app = fastify()
      const registeredUrls: string[] = []
      app.addHook('onRoute', (route) => {
        registeredUrls.push(route.url)
      })

      await app.register(apiDocumentationPlugin, {
        openapi: { info: { title: 'Users API', version: '1.0.0' } },
        exposeInternalDocumentation: true,
        logLevel: 'silent',
      })
      await app.ready()

      // The reference routes, both documents in both formats, and Scalar's
      // own asset routes: everything the plugin adds.
      expect(registeredUrls.length).toBeGreaterThan(0)

      const documented = [
        ...documentedPaths(publicDocument(app)),
        ...documentedPaths(internalDocument(app)),
      ]

      expect(documented).toStrictEqual([])
      await app.close()
    })

    it('leaves a real endpoint under the same prefix documented', async () => {
      const app = fastify()

      await app.register(apiDocumentationPlugin, {
        openapi: { info: { title: 'Users API', version: '1.0.0' } },
        exposeInternalDocumentation: true,
        logLevel: 'silent',
      })
      // A service that serves its own end-user documentation over the API.
      app.get('/documentation/guides/:slug', () => ({}))
      await app.ready()

      expect(documentedPaths(publicDocument(app))).toStrictEqual(['/documentation/guides/{slug}'])
      // Still nothing of the reference's own alongside it.
      expect(
        documentedPaths(internalDocument(app)).filter((path) => path.includes('openapi')),
      ).toStrictEqual([])

      await app.close()
    })
  })

  describe('custom route prefixes', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp({
        publicRoutePrefix: '/reference',
        internalRoutePrefix: '/reference-internal',
        hiddenRoutes: DEFAULT_HIDDEN_ROUTES,
      })
    })

    afterAll(async () => {
      await app.close()
    })

    it('serves both references under the configured prefixes', async () => {
      expect((await app.inject().get('/reference/').end()).statusCode).toBe(200)
      expect((await app.inject().get('/reference-internal/').end()).statusCode).toBe(200)
    })

    it('keeps the reference routes out of both documents even when they are not the default', () => {
      const allPaths = [
        ...documentedPaths(publicDocument(app)),
        ...documentedPaths(internalDocument(app)),
      ]

      expect(allPaths.filter((path) => path.startsWith('/reference'))).toStrictEqual([])
    })
  })

  describe('hooks', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      app = await buildApp({
        internalHooks: {
          onRequest: (_request, reply, done) => {
            reply.code(401).send({ message: 'internal documentation is not public' })
            done()
          },
        },
      })
    })

    afterAll(async () => {
      await app.close()
    })

    it('applies the internal hooks to the internal reference only', async () => {
      expect((await app.inject().get('/documentation/internal/').end()).statusCode).toBe(401)
      expect((await app.inject().get('/documentation/').end()).statusCode).toBe(200)
    })

    it('guards the internal reference with the public hooks when there are no internal ones', async () => {
      const guarded = await buildApp({
        hooks: {
          onRequest: (_request, reply, done) => {
            reply.code(401).send({ message: 'documentation is not public' })
            done()
          },
        },
      })

      expect((await guarded.inject().get('/documentation/').end()).statusCode).toBe(401)
      expect((await guarded.inject().get('/documentation/internal/').end()).statusCode).toBe(401)
      expect(
        (await guarded.inject().get('/documentation/internal/openapi.json').end()).statusCode,
      ).toBe(401)

      await guarded.close()
    })

    it('merges the two per hook name, so the internal reference keeps what it does not replace', async () => {
      const calls: string[] = []
      const guarded = await buildApp({
        hooks: {
          onRequest: (_request, reply, done) => {
            reply.code(401).send({ message: 'public check' })
            done()
          },
          preHandler: (_request, _reply, done) => {
            calls.push('shared preHandler')
            done()
          },
        },
        internalHooks: {
          onRequest: (_request, _reply, done) => {
            calls.push('internal onRequest')
            done()
          },
        },
      })

      // The internal `onRequest` replaces the public one, so the request gets
      // past it, and the public `preHandler` still runs.
      expect((await guarded.inject().get('/documentation/internal/').end()).statusCode).toBe(200)
      expect(calls).toStrictEqual(['internal onRequest', 'shared preHandler'])

      await guarded.close()
    })
  })

  describe('a reference mounted at the root', () => {
    let app: DocumentedApp

    beforeAll(async () => {
      // Built here rather than through `buildApp`, whose `GET /` collides
      // with the reference index route at this prefix.
      app = fastify()
      await app.register(apiDocumentationPlugin, {
        openapi: { info: { title: 'Users API', version: '1.0.0' } },
        publicRoutePrefix: '/',
        internalRoutePrefix: '/internal-docs',
        exposeInternalDocumentation: true,
        logLevel: 'silent',
      })
      app.get('/users', () => ({ status: 'ok' }))
      app.get('/internal/reindex', { schema: { hide: true } }, () => ({ status: 'ok' }))
      await app.ready()
    })

    afterAll(async () => {
      await app.close()
    })

    it('keeps its own routes out of both documents', () => {
      // The reference sits at the root, so these are top-level urls with
      // nothing in common to match on. Only the set of urls it registered
      // covers them.
      for (const path of ['/openapi.json', '/openapi.yaml', '/js/scalar.js']) {
        expect(documentedPaths(publicDocument(app))).not.toContain(path)
        expect(documentedPaths(internalDocument(app))).not.toContain(path)
      }

      expect(documentedPaths(publicDocument(app))).toStrictEqual(['/users'])
      expect(documentedPaths(internalDocument(app))).toStrictEqual(['/internal/reindex', '/users'])
    })
  })

  describe('openapi metadata', () => {
    it('generates an OpenAPI 3 document even when no metadata is passed', async () => {
      const app = fastify()
      await app.register(apiDocumentationPlugin, {
        // Omitted by a JavaScript caller: `@fastify/swagger` reads an absent
        // `openapi` as a request for Swagger 2.0, which cannot carry the
        // component references the transforms produce.
        ...({} as { openapi: ApiDocumentationPluginOptions['openapi'] }),
        logLevel: 'silent',
      })
      app.get('/users', () => ({ status: 'ok' }))
      await app.ready()

      const response = await app.inject().get('/documentation/openapi.json').end()

      expect(response.statusCode).toBe(200)
      expect(response.json<{ openapi?: string; swagger?: string }>().openapi).toMatch(/^3./)

      await app.close()
    })
  })

  describe('field-level visibility', () => {
    const WIDGET_SCHEMA = z
      .object({ id: z.string(), internalRef: z.string().meta({ visibility: 'internal' }) })
      .meta({ id: 'Widget' })

    const buildApp = async (
      options: Partial<ApiDocumentationPluginOptions> = {},
    ): Promise<DocumentedApp> => {
      const app = fastify()
      app.setValidatorCompiler(validatorCompiler)
      app.setSerializerCompiler(serializerCompiler)

      await app.register(apiDocumentationPlugin, {
        openapi: { info: { title: 'Widgets API', version: '1.0.0' } },
        exposeInternalDocumentation: true,
        transform: createJsonSchemaTransform({}),
        transformObject: createJsonSchemaTransformObject({}),
        logLevel: 'silent',
        ...options,
      })

      const typedApp = app.withTypeProvider<ZodTypeProvider>()

      // Inline schemas: an internal response field and an internal query param.
      typedApp.get(
        '/gadgets',
        {
          schema: {
            querystring: z.object({
              page: z.number().optional(),
              internalCursor: z.string().optional().meta({ visibility: 'internal' }),
            }),
            response: {
              200: z.object({
                id: z.string(),
                internalInline: z.string().meta({ visibility: 'internal' }),
              }),
            },
          },
        },
        () => ({ id: '1', internalInline: 'x' }),
      )

      // Registered schema: the internal field lives in `components.schemas.Widget`,
      // reached only through a `$ref` from the response.
      typedApp.get('/widgets', { schema: { response: { 200: WIDGET_SCHEMA } } }, () => ({
        id: '1',
        internalRef: 'x',
      }))

      await app.ready()

      return app as DocumentedApp
    }

    const operation = (document: OpenApiDocument | undefined, path: string): FreeformRecord =>
      (document?.paths?.[path] as FreeformRecord | undefined)?.get

    const responsePropertyNames = (
      document: OpenApiDocument | undefined,
      path: string,
    ): string[] => {
      const schema = operation(document, path).responses['200'].content['application/json'].schema
      return Object.keys(schema.properties ?? {})
    }

    const parameterNames = (document: OpenApiDocument | undefined, path: string): string[] =>
      (operation(document, path).parameters as FreeformRecord[]).map((parameter) => parameter.name)

    const componentPropertyNames = (
      document: OpenApiDocument | undefined,
      name: string,
    ): string[] =>
      Object.keys((document?.components?.schemas?.[name] as FreeformRecord | undefined)?.properties)

    let app: DocumentedApp | undefined

    afterEach(async () => {
      await app?.close()
      app = undefined
    })

    describe('public document', () => {
      it('drops internal fields from an inline response schema', async () => {
        app = await buildApp()

        expect(responsePropertyNames(publicDocument(app), '/gadgets')).toStrictEqual(['id'])
      })

      it('drops internal query parameters', async () => {
        app = await buildApp()

        expect(parameterNames(publicDocument(app), '/gadgets')).toStrictEqual(['page'])
      })

      it('drops internal fields from a registered component schema', async () => {
        app = await buildApp()

        expect(componentPropertyNames(publicDocument(app), 'Widget')).toStrictEqual(['id'])
      })
    })

    describe('internal document', () => {
      it('keeps internal fields in the inline response schema', async () => {
        app = await buildApp()

        expect(responsePropertyNames(internalDocument(app), '/gadgets')).toStrictEqual([
          'id',
          'internalInline',
        ])
      })

      it('keeps internal query parameters', async () => {
        app = await buildApp()

        expect(parameterNames(internalDocument(app), '/gadgets')).toStrictEqual([
          'page',
          'internalCursor',
        ])
      })

      it('keeps internal fields in a registered component schema', async () => {
        app = await buildApp()

        expect(componentPropertyNames(internalDocument(app), 'Widget')).toStrictEqual([
          'id',
          'internalRef',
        ])
      })
    })

    describe('stripInternalFields: false', () => {
      it('keeps internal fields and the visibility marker in the public document', async () => {
        app = await buildApp({ stripInternalFields: false })

        expect(componentPropertyNames(publicDocument(app), 'Widget')).toStrictEqual([
          'id',
          'internalRef',
        ])
        expect(JSON.stringify(publicDocument(app))).toContain('visibility')
      })
    })
  })
})
