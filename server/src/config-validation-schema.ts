import JOI from 'joi';
import { EnvironmentEnum } from './common/enums';

export const configValidationSchema = JOI.object({
  NODE_ENV: JOI.string()
    .valid(...Object.values(EnvironmentEnum))
    .default(EnvironmentEnum.Dev),
  APP_PORT: JOI.number().port().required(),
  DATABASE_HOST: JOI.string().hostname().required(),
  DATABASE_USER: JOI.string().required(),
  DATABASE_PASSWORD: JOI.string().required(),
  DATABASE_NAME: JOI.string().required(),
  REDIS_HOST: JOI.string().hostname().required(),
  REDIS_PORT: JOI.number().port().required(),
  RABBITMQ_HOST: JOI.string().hostname().required(),
  RABBITMQ_PORT: JOI.number().port().required(),
  RABBITMQ_USER: JOI.string().required(),
  RABBITMQ_PASSWORD: JOI.string().required(),
  AUTH_SECRET: JOI.string().required(),
  AUTH_REFRESH_SECRET: JOI.string().required(),
  MCP_PORT: JOI.number().port(),
  ENTRA_TENANT_ID: JOI.string().guid().required(),
  ENTRA_CLIENT_ID: JOI.string().guid().required(),
  MCP_RESOURCE_URL: JOI.string()
    .uri({ scheme: ['http', 'https'] })
    .required(),
});
