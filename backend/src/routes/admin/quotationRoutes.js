import express from 'express';
import {
  getQuotations,
  getQuotationById,
  createQuotation,
  updateQuotation,
  updateQuotationStatus,
  deleteQuotation,
} from '../../controllers/admin/quotationController.js';
import { protect, authorizePermission } from '../../middlewares/authMiddleware.js';

const router = express.Router();

router.route('/')
  .get(protect, authorizePermission('quotations', 'view'), getQuotations)
  .post(protect, authorizePermission('quotations', 'create'), createQuotation);

router.route('/:id')
  .get(protect, authorizePermission('quotations', 'view'), getQuotationById)
  .put(protect, authorizePermission('quotations', 'edit'), updateQuotation)
  .delete(protect, authorizePermission('quotations', 'delete'), deleteQuotation);

router.route('/:id/status')
  .patch(protect, authorizePermission('quotations', 'edit'), updateQuotationStatus);

export default router;
