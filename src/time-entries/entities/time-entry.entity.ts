import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';
import { Employee } from '@/employees/entities/employee.entity';
import { TimeEntryStatus } from '@/time-entries/enum/time-entry-status.enum';

@Entity('time_entries')
// Non-unique composite index backing (employeeId, date) lookups. Uniqueness
// for live rows is enforced in the service (409 on duplicate) — a hard DB
// unique index would also cover soft-deleted rows and block re-creating an
// entry for a day whose entry was deleted.
@Index('IDX_time_entries_employeeId_date', ['employeeId', 'date'])
export class TimeEntry {
  @PrimaryGeneratedColumn()
  id: number;

  // Relationship: TimeEntry belongs to Employee
  @ManyToOne(() => Employee, (employee) => employee.timeEntries, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'employeeId' })
  employee: Employee;

  // For easier access / queries
  @Column()
  employeeId: number;

  @Column({ type: 'date' })
  date: Date;

  // Spec uses clockIn / clockOut
  @Column({ type: 'time' })
  clockIn: string; // HH:mm:ss

  @Column({ type: 'time', nullable: true })
  clockOut: string | null; // HH:mm:ss

  // V1: status about completeness of data
  @Column({
    type: 'varchar',
    length: 20,
    default: TimeEntryStatus.INCOMPLETE,
  })
  status: TimeEntryStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;
}
