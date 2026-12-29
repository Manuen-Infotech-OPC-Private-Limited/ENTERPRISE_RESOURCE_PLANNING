import { v2 as cloudinary } from 'cloudinary';

const REQUIRED_ENV_VARS = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
];

let configured = false;

/**
 * Configure Cloudinary lazily so ESM import hoisting in Server.js
 * (routes imported before dotenv.config()) cannot lock in undefined credentials.
 */
export const ensureCloudinaryConfigured = () => {
  const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    const err = new Error(
      `Cloudinary is not configured. Missing environment variable(s): ${missing.join(', ')}.`
    );
    err.statusCode = 500;
    throw err;
  }

  const current = cloudinary.config();
  if (
    !configured ||
    current.cloud_name !== process.env.CLOUDINARY_CLOUD_NAME ||
    current.api_key !== process.env.CLOUDINARY_API_KEY ||
    current.api_secret !== process.env.CLOUDINARY_API_SECRET
  ) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }

  return cloudinary;
};

if (REQUIRED_ENV_VARS.every((key) => Boolean(process.env[key]))) {
  ensureCloudinaryConfigured();
}

export default cloudinary;
