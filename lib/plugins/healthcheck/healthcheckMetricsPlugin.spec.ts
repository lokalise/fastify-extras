import { buildClient, sendGet } from '@lokalise/backend-http-client'
import type { Either } from '@lokalise/universal-ts-utils/either'
import type { FastifyInstance } from 'fastify'
import fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod/v4'
import { metricsPlugin } from '../metricsPlugin.ts'
import type { PrometheusHealthCheck } from './healthcheckMetricsPlugin.ts'
import {
  healthcheckMetricsPlugin,
  wrapHealthCheckForPrometheus,
} from './healthcheckMetricsPlugin.ts'

const UNKNOWN_RESPONSE_SCHEMA = z.unknown()

let app: FastifyInstance

const TEST_REQUEST_OPTIONS = {
  requestLabel: 'test',
  responseSchema: UNKNOWN_RESPONSE_SCHEMA,
}

async function initApp(healthChecks: PrometheusHealthCheck[]) {
  const testApp = fastify()
  app = testApp
  await app.register(metricsPlugin, {
    bindAddress: '0.0.0.0',
    logger: false,
    errorObjectResolver: (err: unknown) => err,
  })
  await app.register(healthcheckMetricsPlugin, {
    healthChecks,
  })

  await app.ready()
  return app
}

describe('healthcheckMetricsPlugin', () => {
  afterEach(async () => {
    await app.close()
  })

  it('returns positive healthcheck results', async () => {
    app = await initApp([
      {
        name: 'test_healthcheck',
        // eslint-disable-next-line @typescript-eslint/require-await
        checker: () => {
          return Promise.resolve({
            checkPassed: true,
            checkTimeInMsecs: 345,
          })
        },
      },
    ])

    const response = await sendGet(
      buildClient('http://127.0.0.1:9080'),
      '/metrics',
      TEST_REQUEST_OPTIONS,
    )

    expect(response.result.statusCode).toBe(200)
    expect(response.result.body).toContain('test_healthcheck_availability 1')
    expect(response.result.body).toContain('test_healthcheck_latency_msecs 345')
  })

  it('returns negative healthcheck results', async () => {
    app = await initApp([
      {
        name: 'test_healthcheck',
        // eslint-disable-next-line @typescript-eslint/require-await
        checker: () => {
          return Promise.resolve({
            checkPassed: false,
            checkTimeInMsecs: 1450,
          })
        },
      },
    ])

    const response = await sendGet(
      buildClient('http://127.0.0.1:9080'),
      '/metrics',
      TEST_REQUEST_OPTIONS,
    )

    expect(response.result.statusCode).toBe(200)
    expect(response.result.body).toContain('test_healthcheck_availability 0')
    expect(response.result.body).toContain('test_healthcheck_latency_msecs 1450')
  })

  it('returns mixed healthcheck results', async () => {
    app = await initApp([
      {
        name: 'test_healthcheck_1',
        // eslint-disable-next-line @typescript-eslint/require-await
        checker: () => {
          return Promise.resolve({
            checkPassed: true,
            checkTimeInMsecs: 345,
          })
        },
      },
      {
        name: 'test_healthcheck_2',
        // eslint-disable-next-line @typescript-eslint/require-await
        checker: () => {
          return Promise.resolve({
            checkPassed: false,
            checkTimeInMsecs: 1450,
          })
        },
      },
    ])

    const response = await sendGet(
      buildClient('http://127.0.0.1:9080'),
      '/metrics',
      TEST_REQUEST_OPTIONS,
    )

    expect(response.result.statusCode).toBe(200)
    expect(response.result.body).toContain('test_healthcheck_1_availability 1')
    expect(response.result.body).toContain('test_healthcheck_1_latency_msecs 345')

    expect(response.result.body).toContain('test_healthcheck_2_availability 0')
    expect(response.result.body).toContain('test_healthcheck_2_latency_msecs 1450')
  })

  it('throws on invalid healthcheck name', async () => {
    await expect(
      initApp([
        {
          name: 'test healthcheck',
          // eslint-disable-next-line @typescript-eslint/require-await
          checker: () => {
            return Promise.resolve({
              checkPassed: false,
              checkTimeInMsecs: 1450,
            })
          },
        },
      ]),
    ).rejects.toThrow(/Invalid metric name/)
  })

  it('wrapped healthcheck returns positive healthcheck results', async () => {
    app = await initApp([
      wrapHealthCheckForPrometheus((): Promise<Either<Error, true>> => {
        return Promise.resolve({
          result: true,
        })
      }, 'test_healthcheck'),
    ])

    const response = await sendGet(
      buildClient('http://127.0.0.1:9080'),
      '/metrics',
      TEST_REQUEST_OPTIONS,
    )

    expect(response.result.statusCode).toBe(200)
    expect(response.result.body).toContain('test_healthcheck_availability 1')
    expect(response.result.body).toContain('test_healthcheck_latency_msecs')
  })
})
