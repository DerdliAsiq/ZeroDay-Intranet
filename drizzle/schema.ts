import { integer, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["admin", "mentor", "student"]);
export const accountStatusEnum = pgEnum("account_status", ["pending", "approved", "rejected"]);
export const taskStatusEnum = pgEnum("task_status", ["active", "archived"]);
export const lessonStatusEnum = pgEnum("lesson_status", ["active", "archived"]);
export const submissionStatusEnum = pgEnum("submission_status", ["submitted", "reviewed", "returned"]);

export const specialties = pgTable("specialties", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const userSpecialties = pgTable("user_specialties", {
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  specialtyId: integer("specialtyId").notNull().references(() => specialties.id, { onDelete: "cascade" }),
}, (table) => ({
  pk: primaryKey({ columns: [table.userId, table.specialtyId] }),
}));

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }).unique(),
  username: varchar("username", { length: 64 }).unique(),
  passwordHash: text("passwordHash"),
  sessionVersion: integer("sessionVersion").default(0).notNull(),
  status: accountStatusEnum("status").default("approved").notNull(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: roleEnum("role").default("student").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 240 }).notNull(),
  description: text("description").notNull(),
  dueAt: timestamp("dueAt"),
  status: taskStatusEnum("status").default("active").notNull(),
  allowedTypes: text("allowedTypes").array(),
  assigneeIds: integer("assigneeIds").array(),
  specialtyId: integer("specialtyId").references(() => specialties.id, { onDelete: "set null" }),
  createdBy: integer("createdBy").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const submissions = pgTable("submissions", {
  id: serial("id").primaryKey(),
  taskId: integer("taskId").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  studentId: integer("studentId").notNull().references(() => users.id, { onDelete: "cascade" }),
  note: text("note"),
  fileName: varchar("fileName", { length: 255 }),
  fileUrl: text("fileUrl"),
  fileData: text("fileData"),
  fileType: varchar("fileType", { length: 120 }),
  fileSize: integer("fileSize"),
  status: submissionStatusEnum("status").default("submitted").notNull(),
  feedback: text("feedback"),
  grade: integer("grade"),
  submittedAt: timestamp("submittedAt").defaultNow().notNull(),
  reviewedAt: timestamp("reviewedAt"),
}, (table) => ({
  taskStudentUnique: uniqueIndex("submissions_task_student_unique").on(table.taskId, table.studentId),
}));

export const lessons = pgTable("lessons", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 240 }).notNull(),
  instructor: varchar("instructor", { length: 160 }).notNull(),
  track: varchar("track", { length: 120 }).notNull(),
  room: varchar("room", { length: 120 }),
  startsAt: timestamp("startsAt").notNull(),
  endsAt: timestamp("endsAt").notNull(),
  status: lessonStatusEnum("status").default("active").notNull(),
  specialtyId: integer("specialtyId").references(() => specialties.id, { onDelete: "set null" }),
  createdBy: integer("createdBy").notNull().references(() => users.id, { onDelete: "cascade" }),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
export type Lesson = typeof lessons.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;
export type InsertLesson = typeof lessons.$inferInsert;
export type InsertSubmission = typeof submissions.$inferInsert;
