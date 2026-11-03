import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateDepartmentDto } from '@/departments/dto/create-department.dto';
import { UpdateDepartmentDto } from '@/departments/dto/update-department.dto';
import { Department } from '@/departments/entities/department.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { uniqueViolationToConflict } from '@/common/utils/db-errors.util';
import { Employee } from '@/employees/entities/employee.entity';
import {
  PaginateQuery,
  paginate,
  Paginated,
  FilterOperator,
} from 'nestjs-paginate';

@Injectable()
export class DepartmentsService {
  constructor(
    @InjectRepository(Department)
    private readonly departmentsRepo: Repository<Department>,
    @InjectRepository(Employee)
    private readonly employeesRepo: Repository<Employee>,
  ) {}

  async create(createDepartmentDto: CreateDepartmentDto): Promise<Department> {
    const { name, description } = createDepartmentDto;

    const existingDepartment = await this.departmentsRepo.findOne({
      where: { name },
    });
    if (existingDepartment) {
      throw new ConflictException('Department exists already');
    }

    const department = this.departmentsRepo.create({ name, description });
    try {
      return await this.departmentsRepo.save(department);
    } catch (error) {
      // A soft-deleted department still reserves the unique name
      throw (
        uniqueViolationToConflict(
          error,
          'Department name already exists (note: name is also reserved by soft-deleted departments)',
        ) ?? error
      );
    }
  }

  async findAll(query: PaginateQuery): Promise<Paginated<Department>> {
    return paginate(query, this.departmentsRepo, {
      sortableColumns: ['id', 'name', 'createdAt', 'updatedAt'],
      searchableColumns: ['name', 'description'],
      filterableColumns: {
        name: [FilterOperator.EQ, FilterOperator.ILIKE],
      },
      defaultSortBy: [['id', 'ASC']],
      defaultLimit: 10,
      maxLimit: 100,
    });
  }

  async findByName(name: string): Promise<Department | null> {
    const department = await this.departmentsRepo.findOne({ where: { name } });
    return department;
  }

  async findById(id: number): Promise<Department> {
    const department = await this.departmentsRepo.findOne({ where: { id } });

    if (!department) {
      throw new NotFoundException(`Department with ID ${id} not found`);
    }

    return department;
  }

  async update(
    id: number,
    updateDepartmentDto: UpdateDepartmentDto,
  ): Promise<Department> {
    const department = await this.findById(id);

    if (
      // I am using this piece of code elsewhere, maybe refactor it later
      updateDepartmentDto.name &&
      updateDepartmentDto.name !== department.name
    ) {
      const existingDepartment = await this.departmentsRepo.findOne({
        where: { name: updateDepartmentDto.name },
      });
      if (existingDepartment) {
        throw new ConflictException(
          `Department with name "${updateDepartmentDto.name}" already exists`,
        );
      }
    }

    Object.assign(department, updateDepartmentDto);
    try {
      return await this.departmentsRepo.save(department);
    } catch (error) {
      throw (
        uniqueViolationToConflict(
          error,
          `Department with name "${department.name}" already exists`,
        ) ?? error
      );
    }
  }

  async remove(id: number): Promise<void> {
    const department = await this.findById(id);

    // Block when live (non-soft-deleted) employees are still assigned
    const assigned = await this.employeesRepo
      .createQueryBuilder('employee')
      .where('employee.departmentId = :id', { id })
      .andWhere('employee.deletedAt IS NULL')
      .getCount();

    if (assigned > 0) {
      throw new BadRequestException(
        `Cannot delete department. ${assigned} employee(s) are assigned to this department. Please reassign or remove them first.`,
      );
    }

    await this.departmentsRepo.softRemove(department);
  }

  async findOneWithEmployees(id: number): Promise<Department> {
    const department = await this.departmentsRepo.findOne({
      where: { id },
      relations: ['employees'],
    });

    if (!department) {
      throw new NotFoundException(`Department with ID ${id} not found`);
    }

    return department;
  }

  // // Alternative with explicit type if you want to expose employeeCount in the type
  // async findAllWithEmployeeCount1(): Promise<Array<Department & { employeeCount: number }>> {
  //   return this.departmentsRepo
  //     .createQueryBuilder('dept')
  //     .loadRelationCountAndMap('dept.employeeCount', 'dept.employees')
  //     .getMany() as Promise<Array<Department & { employeeCount: number }>>;
  // }

  async findAllWithEmployeeCount1(): Promise<Department[]> {
    return this.departmentsRepo
      .createQueryBuilder('dept')
      .loadRelationCountAndMap('dept.employeeCount', 'dept.employees')
      .getMany();
  }

  async findAllWithEmployeeCount(
    query: PaginateQuery,
  ): Promise<Paginated<Department>> {
    // Paginate departments first, then attach live employee counts computed
    // with an explicit non-soft-deleted filter (loadRelationCountAndMap does
    // not reliably exclude soft-deleted related rows across drivers).
    const queryBuilder = this.departmentsRepo.createQueryBuilder('dept');

    const result = await paginate(query, queryBuilder, {
      sortableColumns: ['id', 'name', 'createdAt', 'updatedAt'],
      searchableColumns: ['name', 'description'],
      filterableColumns: {
        name: [FilterOperator.EQ, FilterOperator.ILIKE],
      },
      defaultSortBy: [['id', 'ASC']],
      defaultLimit: 10,
      maxLimit: 100,
    });

    const counts = await this.employeesRepo
      .createQueryBuilder('employee')
      .select('employee.departmentId', 'departmentId')
      .addSelect('COUNT(employee.id)', 'count')
      .where('employee.deletedAt IS NULL')
      .andWhere('employee.departmentId IS NOT NULL')
      .groupBy('employee.departmentId')
      .getRawMany();

    const countByDepartment = new Map<number, number>();
    for (const c of counts as Array<{
      departmentId: string | number | null;
      count: string | number | null;
    }>) {
      countByDepartment.set(
        Number(c.departmentId),
        parseInt(String(c.count), 10) || 0,
      );
    }

    const rows = result.data as Array<Department & { employeeCount?: number }>;
    for (const department of rows) {
      department.employeeCount = countByDepartment.get(department.id) ?? 0;
    }

    return result;
  }
}
