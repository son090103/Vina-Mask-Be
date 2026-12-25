const { z } = require("zod");
const { parse } = require("./validate");
const { EVAL_PERIOD, isIsoDate } = require("../../share/evaluation.js");

// ?period=MONTH|QUARTER|YEAR&date=yyyy-mm-dd (ngày bất kỳ trong kỳ, mặc định hôm nay)
const querySchema = z.object({
  period: z
    .enum(Object.values(EVAL_PERIOD), { error: "Kỳ đánh giá chỉ là tháng, quý hoặc năm" })
    .default(EVAL_PERIOD.MONTH),
  date: z
    .string()
    .refine(isIsoDate, { error: "Ngày không hợp lệ (yyyy-mm-dd)" })
    .optional(),
});

const query = (data) => parse(querySchema, data);

module.exports = { query };
