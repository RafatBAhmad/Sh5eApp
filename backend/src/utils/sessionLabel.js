/** وصف محتوى جلسة التسميع بالعربية — يُستعمل في الإشعارات والتقارير */

const isReviewSession = (recitation) =>
  ['block_review', 'cumulative_review'].includes(recitation?.kind);

const sessionContentLabel = (recitation) => {
  if (!isReviewSession(recitation)) {
    return `${recitation?.parts?.length || 0} جزء`;
  }
  const from = recitation.reviewRange?.from;
  const to = recitation.reviewRange?.to;
  const range = from === to ? `الجزء ${from}` : `الأجزاء ${from}–${to}`;
  return recitation.kind === 'cumulative_review'
    ? `سرد تراكمي من الجزء 1 إلى ${to}`
    : `سرد ${range}`;
};

module.exports = { sessionContentLabel, isReviewSession };
