import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export type RubricItem = { label: string; max: number };

export const roleEnum = pgEnum("role", ["admin", "mentor", "student"]);
export const accountStatusEnum = pgEnum("account_status", [
  "pending",
  "approved",
  "rejected",
]);
export const taskStatusEnum = pgEnum("task_status", ["active", "archived"]);
export const lessonStatusEnum = pgEnum("lesson_status", ["active", "archived"]);
export const submissionStatusEnum = pgEnum("submission_status", [
  "submitted",
  "reviewed",
  "returned",
]);

export const specialties = pgTable("specialties", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const userSpecialties = pgTable(
  "user_specialties",
  {
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    specialtyId: integer("specialtyId")
      .notNull()
      .references(() => specialties.id, { onDelete: "cascade" }),
  },
  table => ({
    pk: primaryKey({ columns: [table.userId, table.specialtyId] }),
  })
);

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
  // Qiymətləndirmə meyarları; maksimumların cəmi 10. Null = tək qiymət.
  rubric: jsonb("rubric").$type<RubricItem[]>(),
  specialtyId: integer("specialtyId").references(() => specialties.id, {
    onDelete: "set null",
  }),
  createdBy: integer("createdBy")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const submissions = pgTable(
  "submissions",
  {
    id: serial("id").primaryKey(),
    taskId: integer("taskId")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    studentId: integer("studentId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    note: text("note"),
    fileName: varchar("fileName", { length: 255 }),
    fileUrl: text("fileUrl"),
    fileData: text("fileData"),
    fileType: varchar("fileType", { length: 120 }),
    fileSize: integer("fileSize"),
    status: submissionStatusEnum("status").default("submitted").notNull(),
    feedback: text("feedback"),
    grade: integer("grade"),
    // tasks.rubric sırası ilə meyar balları.
    rubricScores: jsonb("rubricScores").$type<number[]>(),
    submittedAt: timestamp("submittedAt").defaultNow().notNull(),
    reviewedAt: timestamp("reviewedAt"),
  },
  table => ({
    taskStudentUnique: uniqueIndex("submissions_task_student_unique").on(
      table.taskId,
      table.studentId
    ),
  })
);

export const lessons = pgTable("lessons", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 240 }).notNull(),
  instructor: varchar("instructor", { length: 160 }).notNull(),
  track: varchar("track", { length: 120 }).notNull(),
  room: varchar("room", { length: 120 }),
  startsAt: timestamp("startsAt").notNull(),
  endsAt: timestamp("endsAt").notNull(),
  status: lessonStatusEnum("status").default("active").notNull(),
  specialtyId: integer("specialtyId").references(() => specialties.id, {
    onDelete: "set null",
  }),
  createdBy: integer("createdBy")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

// coming: tələbənin "gələcəyəm" işarəsi; present: mentorun yoklaması (null = aparılmayıb).
export const lessonAttendance = pgTable(
  "lesson_attendance",
  {
    lessonId: integer("lessonId")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    studentId: integer("studentId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coming: boolean("coming").default(false).notNull(),
    present: boolean("present"),
  },
  table => ({
    pk: primaryKey({ columns: [table.lessonId, table.studentId] }),
  })
);

export const resources = pgTable("resources", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 240 }).notNull(),
  url: varchar("url", { length: 2000 }).notNull(),
  description: text("description"),
  // restrict: ixtisas silinəndə resurs "ümumi" olub hamıya açılmasın.
  specialtyId: integer("specialtyId").references(() => specialties.id, {
    onDelete: "restrict",
  }),
  // Tələbənin təklifi mentor təsdiqinə qədər false.
  approved: boolean("approved").default(false).notNull(),
  createdBy: integer("createdBy")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

// Mentorun təyin etdiyi rozet çeşidi. Görünüş yalnız açar kimi saxlanır (shared/badges.ts).
export const badges = pgTable("badges", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 40 }).notNull(),
  description: varchar("description", { length: 200 }),
  color: varchar("color", { length: 16 }).notNull(),
  shape: varchar("shape", { length: 16 }).notNull(),
  // Yüklənmiş şəkil (xam PNG-nin base64-ü). Boşdursa hazır rəng+şəkil istifadə olunur.
  imageData: text("imageData"),
  imageUpdatedAt: timestamp("imageUpdatedAt"),
  // restrict: ixtisas silinəndə rozet "ümumi" olub hamıya açılmasın.
  specialtyId: integer("specialtyId").references(() => specialties.id, {
    onDelete: "restrict",
  }),
  // Yaradan silinsə çeşid qalır.
  createdBy: integer("createdBy").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const badgeAwards = pgTable(
  "badge_awards",
  {
    id: serial("id").primaryKey(),
    badgeId: integer("badgeId")
      .notNull()
      .references(() => badges.id, { onDelete: "cascade" }),
    studentId: integer("studentId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    awardedBy: integer("awardedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    // Eyni rozet eyni tələbəyə bir dəfə verilir.
    once: uniqueIndex("badge_awards_badge_student").on(
      table.badgeId,
      table.studentId
    ),
  })
);

// Heyət əməliyyatlarının jurnalı. actorId-də xarici açar yoxdur: istifadəçi silinsə də qeyd qalır.
export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actorId: integer("actorId").notNull(),
  actorName: text("actorName").notNull(),
  action: varchar("action", { length: 80 }).notNull(),
  target: text("target"),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
  ip: varchar("ip", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const examStatusEnum = pgEnum("exam_status", [
  "draft",
  "active",
  "closed",
]);
export const examQuestionTypeEnum = pgEnum("exam_question_type", [
  "single",
  "multiple",
  "true_false",
]);
export const examAttemptStatusEnum = pgEnum("exam_attempt_status", [
  "in_progress",
  "finished",
]);
export const examResultsModeEnum = pgEnum("exam_results_mode", [
  "immediate",
  "manual",
]);

export const exams = pgTable("exams", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 240 }).notNull(),
  description: text("description"),
  // restrict: ixtisas silinəndə imtahan "ümumi" olub hamıya açılmasın.
  specialtyId: integer("specialtyId").references(() => specialties.id, {
    onDelete: "restrict",
  }),
  durationMin: integer("durationMin").notNull(),
  opensAt: timestamp("opensAt"),
  closesAt: timestamp("closesAt"),
  accessCodeHash: text("accessCodeHash"),
  status: examStatusEnum("status").default("draft").notNull(),
  // Keçid faizi (1-100): bal × 100 ≥ passPercent × maksimum bal → keçdi.
  passPercent: integer("passPercent").notNull(),
  // immediate: tələbə təhvil verən kimi nəticəni görür; manual: mentor elan edəndə (resultsVisible).
  resultsMode: examResultsModeEnum("resultsMode").default("manual").notNull(),
  resultsVisible: boolean("resultsVisible").default(false).notNull(),
  shuffle: boolean("shuffle").default(true).notNull(),
  // Boş/null = hər yerdən. Doluysa yalnız bu IP/CIDR-lərdən başlamaq olar.
  allowedIps: text("allowedIps").array(),
  createdBy: integer("createdBy")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const examQuestions = pgTable(
  "exam_questions",
  {
    id: serial("id").primaryKey(),
    examId: integer("examId")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: examQuestionTypeEnum("type").notNull(),
    text: text("text").notNull(),
    options: jsonb("options").$type<string[]>().notNull(),
    // Düzgün variantların indeksləri (options massivində).
    correct: jsonb("correct").$type<number[]>().notNull(),
    points: integer("points").default(1).notNull(),
  },
  table => ({
    examIdx: index("exam_questions_exam_idx").on(table.examId),
  })
);

export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: serial("id").primaryKey(),
    examId: integer("examId")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    studentId: integer("studentId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("startedAt").defaultNow().notNull(),
    deadlineAt: timestamp("deadlineAt").notNull(),
    submittedAt: timestamp("submittedAt"),
    score: integer("score"),
    status: examAttemptStatusEnum("status").default("in_progress").notNull(),
    // Tələbəyə göstərilən sual sırası və hər sual üçün variant sırası (orijinal indekslər).
    questionOrder: jsonb("questionOrder").$type<number[]>().notNull(),
    optionOrder: jsonb("optionOrder")
      .$type<Record<string, number[]>>()
      .notNull(),
    ip: varchar("ip", { length: 64 }),
  },
  table => ({
    examStudentUnique: uniqueIndex("exam_attempts_exam_student_unique").on(
      table.examId,
      table.studentId
    ),
  })
);

export type ExamAnswerValue = { choices: number[] };

export const examAnswers = pgTable(
  "exam_answers",
  {
    id: serial("id").primaryKey(),
    attemptId: integer("attemptId")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    questionId: integer("questionId")
      .notNull()
      .references(() => examQuestions.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<ExamAnswerValue>().notNull(),
    isCorrect: boolean("isCorrect"),
    points: integer("points"),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  table => ({
    attemptQuestionUnique: uniqueIndex(
      "exam_answers_attempt_question_unique"
    ).on(table.attemptId, table.questionId),
  })
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type Submission = typeof submissions.$inferSelect;
export type Lesson = typeof lessons.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;
export type InsertResource = typeof resources.$inferInsert;
export type InsertBadge = typeof badges.$inferInsert;
export type InsertBadgeAward = typeof badgeAwards.$inferInsert;
export type InsertLesson = typeof lessons.$inferInsert;
export type InsertSubmission = typeof submissions.$inferInsert;
export type Exam = typeof exams.$inferSelect;
export type InsertExam = typeof exams.$inferInsert;
export type ExamQuestion = typeof examQuestions.$inferSelect;
export type InsertExamQuestion = typeof examQuestions.$inferInsert;
export type ExamAttempt = typeof examAttempts.$inferSelect;
export type ExamAnswer = typeof examAnswers.$inferSelect;
