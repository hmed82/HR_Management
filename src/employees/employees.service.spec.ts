import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmployeesService } from './employees.service';
import { Employee } from './entities/employee.entity';
import { DepartmentsService } from '@/departments/departments.service';

type FakeQueryBuilder = {
  leftJoin: (relation: string, alias: string) => FakeQueryBuilder;
  select: (selection: string | string[]) => FakeQueryBuilder;
  addSelect: (selection: string) => FakeQueryBuilder;
  where: (condition: string) => FakeQueryBuilder;
  andWhere: (condition: string) => FakeQueryBuilder;
  groupBy: (column: string) => FakeQueryBuilder;
  addGroupBy: (column: string) => FakeQueryBuilder;
  getRawMany: () => Promise<unknown[]>;
  getRawOne: () => Promise<unknown>;
};

describe('EmployeesService', () => {
  let service: EmployeesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmployeesService,
        { provide: getRepositoryToken(Employee), useValue: {} },
        { provide: DepartmentsService, useValue: {} },
      ],
    }).compile();

    service = module.get<EmployeesService>(EmployeesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getStatistics', () => {
    // PostgreSQL stores `isActive` as a real boolean and rejects
    // `boolean = integer` at query time (HTTP 500 in production). SQLite and
    // MySQL accept `= true` / `= false`, so the portable form is mandatory.
    it('compares isActive against boolean literals, not 1 / 0', async () => {
      const selects: string[][] = [];

      const makeQueryBuilder = (): FakeQueryBuilder => {
        const captured: string[] = [];
        selects.push(captured);
        const qb: FakeQueryBuilder = {
          leftJoin: () => qb,
          select: (selection) => {
            captured.push(
              ...(Array.isArray(selection) ? selection : [selection]),
            );
            return qb;
          },
          addSelect: (selection) => {
            captured.push(selection);
            return qb;
          },
          where: () => qb,
          andWhere: () => qb,
          groupBy: () => qb,
          addGroupBy: () => qb,
          getRawMany: () =>
            Promise.resolve([
              { departmentId: 1, departmentName: 'Technique', count: '2' },
            ]),
          getRawOne: () =>
            Promise.resolve({ total: '2', active: '1', inactive: '1' }),
        };
        return qb;
      };

      const repo = {
        createQueryBuilder: jest.fn(makeQueryBuilder),
      } as unknown as Repository<Employee>;

      const testModule = await Test.createTestingModule({
        providers: [
          EmployeesService,
          { provide: getRepositoryToken(Employee), useValue: repo },
          { provide: DepartmentsService, useValue: {} },
        ],
      }).compile();

      const statsService = testModule.get<EmployeesService>(EmployeesService);
      const stats = await statsService.getStatistics();

      const statsSql = selects.flat().join('\n');
      expect(statsSql).toContain('employee.isActive = true');
      expect(statsSql).toContain('employee.isActive = false');
      expect(statsSql).not.toMatch(/isActive\s*=\s*[01]\b/);

      expect(stats).toEqual({
        total: 2,
        active: 1,
        inactive: 1,
        byDepartment: [
          { departmentId: 1, departmentName: 'Technique', count: 2 },
        ],
      });
    });
  });
});
