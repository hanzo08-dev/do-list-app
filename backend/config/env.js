const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const env = {
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'dev_insecure_jwt_secret_change_in_production_please',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  dbPath: path.resolve(process.cwd(), process.env.DB_PATH || './data/dolist.sqlite'),
  corsOrigin: process.env.CORS_ORIGIN || '*'
};

if (env.nodeEnv === 'production' && env.jwtSecret.startsWith('dev_insecure')) {
  console.warn('[SECURITY WARNING] Please set a strong JWT_SECRET environment variable in production!');
}

module.exports = env;
