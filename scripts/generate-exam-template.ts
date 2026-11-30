import { writeFile } from "node:fs/promises";
import { TEMPLATE_LINES, buildExamDocx } from "../server/examTemplate";

const out = new URL("../client/public/imtahan-sablon.docx", import.meta.url);
await writeFile(out, await buildExamDocx(TEMPLATE_LINES));
console.log(`Yazıldı: ${out.pathname}`);
