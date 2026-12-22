import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import { loginSchema, signupSchema } from './auth.schema.js';
import { getUserById, login, signup } from './auth.service.js';

export function createAuthRouter({ getPoolFn } = {}) {
  const router = Router();

  router.post(
    '/signup',
    validateBody(signupSchema),
    asyncHandler(async (req, res) => {
      const result = await signup(req.body, getPoolFn?.());
      res.status(201).json(result);
    })
  );

  router.post(
    '/login',
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const result = await login(req.body, getPoolFn?.());
      res.status(200).json(result);
    })
  );

  router.get(
    '/me',
    authenticate,
    asyncHandler(async (req, res) => {
      const user = await getUserById(req.user.id, getPoolFn?.());
      res.status(200).json({ user });
    })
  );

  return router;
}
