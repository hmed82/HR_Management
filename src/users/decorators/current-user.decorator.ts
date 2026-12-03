import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '@/users/enums/user-role.enum';

export interface JwtUser {
  id: number;
  role: UserRole;
  isActive: boolean;
}

export const CurrentUser = createParamDecorator(
  (_data: never, context: ExecutionContext): JwtUser | undefined => {
    const request = context.switchToHttp().getRequest<Request>();
    return request.user as JwtUser | undefined; // set by JwtStrategy
  },
);
