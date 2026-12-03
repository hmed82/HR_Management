import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { UserRole } from '@/users/enums/user-role.enum';
import type { JwtUser } from '@/users/decorators/current-user.decorator';

interface RequestWithUser {
  user?: JwtUser;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  // Check if route requires specific roles
  canActivate(context: ExecutionContext): boolean {
    // READ the metadata attached by @Roles()
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY, // What metadata key to look for
      [
        context.getHandler(), // Check: Does the METHOD have @Public()?
        context.getClass(), // Check: Does the CLASS have @Public()?
      ],
    );

    if (!requiredRoles) {
      return true; // No role requirement, allow
    }

    // Get user from request (set by JwtStrategy via request.user)
    const { user } = context.switchToHttp().getRequest<RequestWithUser>();

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }

    return true;
  }
}
