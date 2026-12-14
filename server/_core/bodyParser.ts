import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { getSessionTokenFromRequest, verifySessionToken } from "./auth";
import { procedureNames, trpcReject } from "./rateLimit";

// replaceQuestions: 300 sual × (5000 + 5×1000 simvol), Azərbaycan hərfləri UTF-8-də 2 bayt → ~6mb ola bilər.
const LARGE_BODY_PROCEDURES = new Set([
  "submissions.create",
  "exams.parseWord",
  "exams.replaceQuestions",
]);

// 20MB fayl base64-də ~27MB olur; JSON gövdəsi üçün kiçik ehtiyatla 30mb — amma yalnız fayl
// qəbul edən prosedurlarda. Qalanları 4mb (300 suallıq imtahan ~3mb): qeydiyyat kimi açıq
// endpoint'lərə nəhəng gövdə göndərib yaddaşı/bazanı doldurmaq olmasın.
const largeJson = express.json({ limit: "30mb" });
export const smallJson = express.json({ limit: "4mb" });

// Böyük gövdə yaddaşa alınmazdan ƏVVƏL token imzası yoxlanır (bazaya müraciət etmədən):
// girişsiz biri 30MB-lıq sorğularla 512MB-lıq serveri yıxa bilməsin.
export async function jsonBody(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!procedureNames(req.path).some(n => LARGE_BODY_PROCEDURES.has(n)))
    return smallJson(req, res, next);
  try {
    if (!(await verifySessionToken(getSessionTokenFromRequest(req)))) {
      trpcReject(req, res, "UNAUTHORIZED", "Daxil olmaq lazımdır");
      return;
    }
  } catch (e) {
    return next(e);
  }
  return largeJson(req, res, next);
}
