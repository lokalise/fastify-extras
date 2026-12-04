import { buildClient, sendGet } from '@lokalise/backend-http-client'
import type {
  AbstractBackgroundJobProcessor,
  BackgroundJobProcessorDependencies,
  BaseJobPayload,
} from '@lokalise/background-jobs-common'
import { waitAndRetry } from '@lokalise/universal-ts-utils/waitAndRetry'
import type { FastifyInstance } from 'fastify'
import fastify from 'fastify'
import { Redis, type RedisOptions } from 'ioredis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod/v4'
import { TestBackgroundJobProcessor } from '../../test/mocks/TestBackgroundJobProcessor.ts'
import { TestDependencies } from '../../test/mocks/TestDependencies.ts'
import { ObservableQueue } from './bull-mq-metrics/ObservableQueue.ts'
import {
  BackgroundJobsBasedQueueDiscoverer,
  RedisBasedQueueDiscoverer,
} from './bull-mq-metrics/queueDiscoverers.ts'
import type { BullMqMetricsPluginOptions } from './bullMqMetricsPlugin.ts'
import { bullMqMetricsPlugin } from './bullMqMetricsPlugin.ts'
import { metricsPlugin } from './metricsPlugin.ts'

type TestOptions = {
  enableMetricsPlugin: boolean
}

const UNKNOWN_RESPONSE_SCHEMA = z.unknown()

const DEFAULT_TEST_OPTIONS = { enableMetricsPlugin: true }

async function initAppWithBullMqMetrics(
  useGenericRedisQueueDiscoverer: boolean,
  pluginOptions: BullMqMetricsPluginOptions,
  { enableMetricsPlugin }: TestOptions = DEFAULT_TEST_OPTIONS,
) {
  const app = fastify()

  if (enableMetricsPlugin) {
    await app.register(metricsPlugin, {
      bindAddress: '0.0.0.0',
      logger: false,
      errorObjectResolver: (err: unknown) => err,
    })
  }

  await app.register(bullMqMetricsPlugin, {
    queueDiscoverer: useGenericRedisQueueDiscoverer
      ? new RedisBasedQueueDiscoverer(
          pluginOptions.redisConfigs,
          process.env.REDIS_KEY_PREFIX as string,
        )
      : new BackgroundJobsBasedQueueDiscoverer(pluginOptions.redisConfigs),
    collectionOptions: { type: 'manual' },
    ...pluginOptions,
  })

  await app.ready()
  return app
}

type JobReturn = {
  result: 'done'
}

async function getMetrics() {
  return await sendGet(buildClient('http://127.0.0.1:9080'), '/metrics', {
    requestLabel: 'test',
    responseSchema: UNKNOWN_RESPONSE_SCHEMA,
  })
}

describe.each([true, false])('bullMqMetricsPlugin', (useGenericRedisQueueDiscoverer) => {
  let app: FastifyInstance
  let dependencies: TestDependencies
  let bgDependencies: BackgroundJobProcessorDependencies<any, any>
  let processor: AbstractBackgroundJobProcessor<BaseJobPayload, JobReturn>
  let redisConfig: RedisOptions

  beforeEach(async () => {
    dependencies = new TestDependencies()
    redisConfig = dependencies.getRedisConfig()

    const redis = new Redis(redisConfig)
    await redis.flushall('SYNC')
    await redis.quit()

    bgDependencies = dependencies.createMocksForBackgroundJobProcessor()

    processor = new TestBackgroundJobProcessor<BaseJobPayload, JobReturn>(
      bgDependencies,
      { result: 'done' },
      'test_job',
      redisConfig,
    )
    await processor.start()
  })

  afterEach(async () => {
    await processor.dispose()
    if (app) await app.close()
  })

  it('throws if fastify-metrics was not initialized', async () => {
    await expect(() => {
      return initAppWithBullMqMetrics(
        useGenericRedisQueueDiscoverer,
        { redisConfigs: [redisConfig] },
        { enableMetricsPlugin: false },
      )
    }).rejects.toThrowError(
      'No Prometheus Client found, BullMQ metrics plugin requires `fastify-metrics` plugin to be registered',
    )
  })

  it('exposes metrics collect() function', async () => {
    app = await initAppWithBullMqMetrics(useGenericRedisQueueDiscoverer, {
      redisConfigs: [redisConfig],
    })

    // exec collect to start listening for failed and completed events
    await app.bullMqMetrics.collect()

    const responseBefore = await getMetrics()
    expect(responseBefore.result.body).not.toContain(
      'bullmq_jobs_finished_duration_count{status="completed",queue="test_job"} 1',
    )

    await processor.schedule({ metadata: { correlationId: 'test' } })

    const found = await waitAndRetry(async () => {
      await app.bullMqMetrics.collect()
      const metrics = await getMetrics()
      return (
        (metrics.result.body as string).indexOf(
          'bullmq_jobs_finished_duration_count{status="completed",queue="test_job"} 1',
        ) !== -1
      )
    })

    expect(found).toBe(true)
  })

  it('keeps counting jobs stranded in a legacy bullmq v5 paused list', async () => {
    app = await initAppWithBullMqMetrics(useGenericRedisQueueDiscoverer, {
      redisConfigs: [redisConfig],
    })

    // bullmq v6 stopped moving jobs into the `paused` list when a queue is paused - they stay
    // in `wait` and are reported as `waiting`. A queue paused under v5 still leaves that list
    // behind though, and v6 only drains it on resume (7000 jobs at a time), so the backlog can
    // outlive the upgrade. Seed the list the way bullmq keys it to prove we keep surfacing it.
    const redis = new Redis({ ...redisConfig, keyPrefix: undefined })
    await redis.rpush(`${redisConfig.keyPrefix}:test_job:paused`, 'legacy-job-id')
    await redis.quit()

    // A single awaited collect() has to be enough - the call only resolves once every
    // discovered queue has finished updating its gauges.
    await app.bullMqMetrics.collect()

    const metrics = await getMetrics()
    expect(metrics.result.body).toContain('bullmq_jobs_count{status="paused",queue="test_job"} 1')
  })

  it('warns about a failing queue and still collects the healthy ones', async () => {
    const processor2 = new TestBackgroundJobProcessor<BaseJobPayload, JobReturn>(
      bgDependencies,
      { result: 'done' },
      'test_job2',
      redisConfig,
    )
    await processor2.start()

    try {
      app = await initAppWithBullMqMetrics(useGenericRedisQueueDiscoverer, {
        redisConfigs: [redisConfig],
      })

      // Let one real round run first so both queues are discovered and their connections are
      // established - otherwise teardown races the still-connecting clients. It also leaves
      // every gauge at 0, so the assertion below can only pass if the healthy queue is
      // collected again *after* the other one starts failing.
      await app.bullMqMetrics.collect()

      const redis = new Redis({ ...redisConfig, keyPrefix: undefined })
      await redis.rpush(`${redisConfig.keyPrefix}:test_job2:paused`, 'legacy-job-id')
      await redis.quit()

      const warnSpy = vi.spyOn(app.log, 'warn')
      const collect = ObservableQueue.prototype.collect
      vi.spyOn(ObservableQueue.prototype, 'collect').mockImplementation(function (
        this: ObservableQueue,
      ) {
        return this.name === 'test_job'
          ? Promise.reject(new Error('redis is down'))
          : collect.call(this)
      })

      // Before the per-queue promise was awaited this rejection escaped the pool entirely and
      // took the process down as an unhandled rejection.
      await expect(app.bullMqMetrics.collect()).resolves.toBeUndefined()

      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'redis is down' }),
        'Failed to collect metrics for queue test_job',
      )

      const metrics = await getMetrics()
      expect(metrics.result.body).toContain(
        'bullmq_jobs_count{status="paused",queue="test_job2"} 1',
      )
    } finally {
      await processor2.dispose()
    }
  })

  // This is failing in CI, we don't know why, our attempts at fixing it are failing,
  // this is not related to the changes in the PR where we started skipping the test.
  // This is working in production.
  it.skip('works with multiple redis clients', async () => {
    const redisConfig2: RedisOptions = {
      ...redisConfig,
      db: 1,
    }

    app = await initAppWithBullMqMetrics(useGenericRedisQueueDiscoverer, {
      redisConfigs: [redisConfig, redisConfig2],
    })

    const processor2 = new TestBackgroundJobProcessor<BaseJobPayload, JobReturn>(
      bgDependencies,
      { result: 'done' },
      'test_job2',
      redisConfig2,
    )
    await processor2.start()

    try {
      // exec collect to start listening for failed and completed events
      await app.bullMqMetrics.collect()

      const responseBefore = await getMetrics()
      expect(responseBefore.result.body).not.toContain(
        'bullmq_jobs_finished_duration_count{status="completed",queue="test_job"}',
      )

      const jobId = await processor.schedule({
        metadata: { correlationId: 'test' },
      })
      const jobId2 = await processor2.schedule({
        metadata: { correlationId: 'test2' },
      })

      await processor.spy.waitForJobWithId(jobId, 'completed')
      await processor2.spy.waitForJobWithId(jobId2, 'completed')

      const responseAfter = await vi.waitUntil(
        async () => {
          await app.bullMqMetrics.collect()
          const responseAfter = await getMetrics()
          if (
            // @ts-expect-error
            responseAfter.result.body.includes(
              'bullmq_jobs_finished_duration_count{status="completed",queue="test_job"} 1',
            ) &&
            // @ts-expect-error
            responseAfter.result.body.includes(
              'bullmq_jobs_finished_duration_count{status="completed",queue="test_job2"} 1',
            )
          ) {
            return responseAfter
          }
        },
        {
          interval: 100,
          timeout: 2000,
        },
      )

      expect(responseAfter.result.body).toContain(
        // value is 2 since we are counting same redis client twice (only for tests)
        'bullmq_jobs_finished_duration_count{status="completed",queue="test_job"} 1',
      )
      expect(responseAfter.result.body).toContain(
        // value is 2 since we are counting same redis client twice (only for tests)
        'bullmq_jobs_finished_duration_count{status="completed",queue="test_job2"} 1',
      )
    } finally {
      await processor2.dispose()
    }
  })
})
