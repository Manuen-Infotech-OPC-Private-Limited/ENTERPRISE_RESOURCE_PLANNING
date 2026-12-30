import express from 'express';
import {
  createProduct,
  getProducts,
  updateProduct,
  updateProductStatus,
  deleteProduct,
} from '../../controllers/admin/productController.js';
import { protect, authorizePermission } from '../../middlewares/authMiddleware.js';

const router = express.Router();

router.route('/')
  .post(protect, authorizePermission('sales', 'create'), createProduct)
  .get(protect, authorizePermission('sales', 'view'), getProducts);

router.patch('/:id/status', protect, authorizePermission('sales', 'edit'), updateProductStatus);

router.route('/:id')
  .put(protect, authorizePermission('sales', 'edit'), updateProduct)
  .delete(protect, authorizePermission('sales', 'delete'), deleteProduct);

export default router;
