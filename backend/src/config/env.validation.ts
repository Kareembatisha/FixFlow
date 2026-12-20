import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  // Application
  PORT: Joi.number().port().default(3000),

  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  // jwt
  JWT_SECRET: Joi.string().min(32).required(),

  // Database
  DB_HOST: Joi.string().required(),

  DB_PORT: Joi.number().port().required(),

  DB_USERNAME: Joi.string().required(),

  DB_PASSWORD: Joi.string().required(),

  DB_DATABASE: Joi.string().required(),

  // Set to "true" for hosted databases that require SSL (Neon, Render, Supabase...)
  DB_SSL: Joi.string().valid('true', 'false').optional(),

  CORS_ORIGINS: Joi.string().optional().allow(''),

  // Folder for uploaded job photos (relative to where the server starts)
  UPLOAD_DIR: Joi.string().optional(),
});
