import { ensureCloudinaryConfigured } from '../config/cloudinary.js';

export const uploadToCloudinary = (file, folder) => {
  return new Promise((resolve, reject) => {
    let cloudinary;
    try {
      cloudinary = ensureCloudinaryConfigured();
    } catch (configError) {
      return reject(configError);
    }

    if (!file || !file.buffer) {
      return reject(new Error('No valid receipt file buffer provided for upload.'));
    }

    const isPdf = file.mimetype === 'application/pdf';

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: isPdf ? 'raw' : 'image',
      },
      (error, result) => {
        if (error) return reject(error);

        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          resourceType: result.resource_type,
        });
      }
    );

    uploadStream.end(file.buffer);
  });
};

export const deleteFromCloudinary = async (
  publicId,
  resourceType = 'image'
) => {
  if (!publicId) return null;

  const cloudinary = ensureCloudinaryConfigured();

  return cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType || 'image',
    invalidate: true,
  });
};
