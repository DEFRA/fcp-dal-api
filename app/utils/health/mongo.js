import { config } from '../../config.js'
import { MONGO_DB_ERROR_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'
import { db, ensureTtlIndexes, mongoClient } from '../../mongo.js'

export const healthCheck = async () => {
  try {
    logger.info(`Connecting to MongoDB on ${config.get('mongo.mongoUrl')}`)
    await mongoClient.connect()
    logger.info('SUCCESS: Connected to MongoDB')
    await ensureTtlIndexes()
    logger.info('SUCCESS: Ensured MongoDB cache TTL indexes')
  } catch (err) {
    logger.error('#DAL - Error connecting to MongoDB', { error: err, code: MONGO_DB_ERROR_001 })
    throw err
  }
}

/**
 * Checks that the existing MongoDB connection still answers. Used by the deep health check, which
 * runs after start-up, so it doesn't reconnect or touch the indexes.
 */
export const pingHealthCheck = async () => {
  try {
    await db.command({ ping: 1 })
  } catch (err) {
    logger.error('#DAL - Error pinging MongoDB', { error: err, code: MONGO_DB_ERROR_001 })
    throw err
  }
}
