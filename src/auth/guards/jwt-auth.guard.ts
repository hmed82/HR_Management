import {
  Injectable,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import type { JwtUser } from '@/users/decorators/current-user.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    // Check if route is marked as public
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(), // Check method decorator
      context.getClass(), // Check class decorator
    ]);

    if (isPublic) {
      return true; // Skip authentication
    }

    // If not public, call Passport JWT
    return super.canActivate(context); // This triggers JwtStrategy
  }

  handleRequest<TUser extends JwtUser>(
    err: Error | undefined,
    user: TUser | false | null | undefined,
    info: (Error & { name?: string }) | undefined,
  ): TUser {
    if (!err && info?.name === 'TokenExpiredError') {
      throw new UnauthorizedException('Token has expired');
    }
    if (!err && info?.name === 'JsonWebTokenError') {
      throw new UnauthorizedException('Invalid token');
    }
    if (err || !user) {
      throw err ?? new UnauthorizedException('Authentication failed');
    }
    return user;
  }
}
