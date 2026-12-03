import 'reflect-metadata';
import bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './data-source';
import { Department } from '../departments/entities/department.entity';
import { Employee } from '../employees/entities/employee.entity';
import { TimeEntry } from '../time-entries/entities/time-entry.entity';
import { TimeEntryStatus } from '../time-entries/enum/time-entry-status.enum';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';

/**
 * Generates a coherent demo dataset: departments, employees and two months of
 * time entries (weekend-aware, mixed COMPLETE / INCOMPLETE / INVALID statuses),
 * plus two non-admin accounts for role testing.
 *
 *   npm run seed:demo
 *   DEMO_FORCE=1 npm run seed:demo   # add demo data even if employees exist
 *
 * Deterministic: a fixed RNG seed produces the same dataset on every run.
 */
const DEMO_PASSWORD = 'Demo1234';

const DEPARTMENTS: Array<{ name: string; description: string }> = [
  {
    name: 'Ingénierie',
    description:
      'Développement produit, infrastructure et maintenance des systèmes internes.',
  },
  {
    name: 'Ressources humaines',
    description:
      'Recrutement, administration du personnel et développement des compétences.',
  },
  {
    name: 'Finance',
    description: 'Comptabilité, budget, trésorerie et contrôle de gestion.',
  },
  {
    name: 'Marketing',
    description: 'Stratégie de marque, communication et génération de leads.',
  },
  {
    name: 'Opérations',
    description:
      'Logistique, approvisionnement et coordination des équipes terrain.',
  },
];

const FIRST_NAMES = [
  'Amine',
  'Yacine',
  'Sofiane',
  'Karim',
  'Nadir',
  'Rachid',
  'Mehdi',
  'Omar',
  'Lina',
  'Amina',
  'Sarah',
  'Nour',
  'Imene',
  'Yasmine',
  'Sofia',
  'Meriem',
  'Bilal',
  'Anis',
  'Walid',
  'Tarek',
  'Hana',
  'Rania',
  'Samir',
  'Farid',
  'Nadia',
  'Zineb',
  'Adel',
  'Leila',
];

const LAST_NAMES = [
  'Benali',
  'Haddad',
  'Bouzid',
  'Cherif',
  'Mansouri',
  'Belkacem',
  'Ziani',
  'Gharbi',
  'Saidi',
  'Brahimi',
  'Toumi',
  'Kadri',
  'Lounis',
  'Meziane',
  'Hamdi',
  'Ould Ali',
  'Ferhat',
  'Belkhir',
  'Amrani',
  'Slimani',
  'Boudiaf',
  'Kessai',
  'Ferhati',
  'Merabet',
  'Chibane',
  'Talbi',
  'Naceri',
  'Regui',
];

/** Deterministic PRNG (mulberry32) so re-runs generate the same dataset. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toTimeString(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

async function seedDemo(): Promise<void> {
  const dataSource = new DataSource(buildDataSourceOptions());

  await dataSource.initialize();
  const queryRunner = dataSource.createQueryRunner();
  const employees = queryRunner.manager.getRepository(Employee);
  const departments = queryRunner.manager.getRepository(Department);
  const timeEntries = queryRunner.manager.getRepository(TimeEntry);
  const users = queryRunner.manager.getRepository(User);

  try {
    await queryRunner.startTransaction();

    const existingEmployees = await employees.count();
    if (existingEmployees > 0 && process.env.DEMO_FORCE !== '1') {
      console.error(
        `Found ${existingEmployees} existing employee(s). ` +
          'Refusing to overwrite. Use DEMO_FORCE=1 to add demo data anyway.',
      );
      process.exitCode = 1;
      await queryRunner.rollbackTransaction();
      return;
    }

    const random = rng(20261203);

    // ---- departments -----------------------------------------------------
    const departmentRows: Department[] = [];
    for (const department of DEPARTMENTS) {
      const found = await departments.findOne({
        where: { name: department.name },
      });
      departmentRows.push(
        found ?? (await departments.save(departments.create(department))),
      );
    }

    // ---- employees -------------------------------------------------------
    const usedEmails = new Set(
      (await employees.find()).map((employee) => employee.email),
    );
    const employeeRows: Employee[] = [];
    for (let i = 0; i < FIRST_NAMES.length; i += 1) {
      const firstName = FIRST_NAMES[i];
      const lastName = LAST_NAMES[i];
      let email = `${firstName}.${lastName}@entreprise.dz`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9.@-]/g, '');
      while (usedEmails.has(email)) email = email.replace('@', `${i}@`);
      usedEmails.add(email);

      // Hire dates spread over the last 8 years; ~2 recent joiners per year.
      const hireYear = 2018 + Math.floor(random() * 8);
      const hireMonth = 1 + Math.floor(random() * 12);
      const hireDay = 1 + Math.floor(random() * 28);
      const hireDate = `${hireYear}-${String(hireMonth).padStart(2, '0')}-${String(hireDay).padStart(2, '0')}`;

      const inactive = random() < 0.08; // ~2 employees out of 28
      employeeRows.push(
        await employees.save(
          employees.create({
            firstName,
            lastName,
            email,
            phone: `0${5 + Math.floor(random() * 3)}${String(
              Math.floor(random() * 90_000_000) + 10_000_000,
            )}`,
            hireDate,
            departmentId: departmentRows[i % departmentRows.length].id,
            isActive: !inactive,
          }),
        ),
      );
    }

    // ---- time entries: last 60 calendar days ------------------------------
    const active = employeeRows.filter((employee) => employee.isActive);
    const today = new Date();
    let entryCount = 0;

    for (let offset = 60; offset >= 1; offset -= 1) {
      const day = new Date(today);
      day.setUTCDate(day.getUTCDate() - offset);
      const weekday = day.getUTCDay(); // 0 Sun … 6 Sat — Algeria: Fri(5)+Sat(6) off
      if (weekday === 5 || weekday === 6) continue;

      for (const employee of active) {
        const roll = random();
        if (roll < 0.25) continue; // day off / leave / telework not recorded

        const statusRoll = random();
        const status =
          statusRoll < 0.85
            ? TimeEntryStatus.COMPLETE
            : statusRoll < 0.95
              ? TimeEntryStatus.INCOMPLETE
              : TimeEntryStatus.INVALID;

        const clockIn = 8 * 3600 + Math.floor(random() * 5400); // 08:00–09:30
        const worked = 7 * 3600 + Math.floor(random() * 7200); // 7–9 h
        const clockOut =
          status === TimeEntryStatus.INCOMPLETE
            ? null
            : status === TimeEntryStatus.INVALID
              ? clockIn - 3600 - Math.floor(random() * 3600) // leaves before arriving
              : clockIn + worked;

        await timeEntries.save(
          timeEntries.create({
            employeeId: employee.id,
            date: toDateString(day),
            clockIn: toTimeString(clockIn),
            clockOut: clockOut === null ? null : toTimeString(clockOut),
            status,
          }),
        );
        entryCount += 1;
      }
    }

    // ---- non-admin accounts ----------------------------------------------
    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 10);
    const demoUsers: Array<{ email: string; name: string; role: UserRole }> = [
      {
        email: 'sarah.connexion@hr.local',
        name: 'Sarah Connexion',
        role: UserRole.USER,
      },
      {
        email: 'karim.lecture@hr.local',
        name: 'Karim Lecture',
        role: UserRole.USER,
      },
    ];
    for (const demo of demoUsers) {
      const exists = await users.findOne({ where: { email: demo.email } });
      if (exists) continue;
      await users.save(
        users.create({
          email: demo.email,
          password: await bcrypt.hash(DEMO_PASSWORD, saltRounds),
          name: demo.name,
          role: demo.role,
          isActive: true,
        }),
      );
    }

    await queryRunner.commitTransaction();
    console.log(
      `Demo data ready: ${departmentRows.length} departments, ` +
        `${employeeRows.length} employees, ${entryCount} time entries, ` +
        `${demoUsers.length} demo users (password: ${DEMO_PASSWORD}).`,
    );
  } catch (error) {
    await queryRunner.rollbackTransaction();
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await queryRunner.release();
    await dataSource.destroy();
  }
}

void seedDemo();
