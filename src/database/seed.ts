import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { UsersService } from '../users/users.service';
import { UserRole } from '../users/enums/user-role.enum';

/**
 * Creates the first admin user from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
 * Usage: npm run seed
 */
async function seed() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.error(
      'ADMIN_EMAIL and ADMIN_PASSWORD must be set in the environment',
    );
    process.exit(1);
  }

  // this creates a Nest application context (without starting an HTTP server) so we can use DI to get the UsersService and create the admin user.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  const usersService = app.get(UsersService);

  try {
    await usersService.create({
      email,
      password,
      role: UserRole.ADMIN,
    });
    console.log(`Admin user created: ${email}`);
  } catch (error) {
    // e.g. admin already exists or password validation failed
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

void seed();
