const { sardStatus, requirementsUpTo, consecutiveFromFirst } =
  require('../src/utils/sardPlan');

/**
 * مسار السرد التدريجي:
 *   سرد الجزء ← كل خمسة أجزاء سرد كتلة ← كل عشرة سرد تراكمي من الأول.
 */
describe('Sard plan engine', () => {
  const block = (from, to) => ({ kind: 'block_review', from, to });
  const cumulative = (to) => ({ kind: 'cumulative_review', from: 1, to });

  describe('التتابع من الجزء الأول', () => {
    it('counts only an unbroken run starting at juz 1', () => {
      expect(consecutiveFromFirst([1, 2, 3])).toBe(3);
      expect(consecutiveFromFirst([1, 2, 4, 5])).toBe(2);
      expect(consecutiveFromFirst([2, 3, 4])).toBe(0);
      expect(consecutiveFromFirst([])).toBe(0);
    });
  });

  describe('المتطلبات', () => {
    it('requires nothing before the fifth juz', () => {
      expect(requirementsUpTo(4)).toEqual([]);
    });

    it('requires the 1-5 block at five', () => {
      const r = requirementsUpTo(5);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ type: 'block_review', from: 1, to: 5 });
    });

    it('requires block 6-10 then cumulative 1-10 at ten, in order', () => {
      const r = requirementsUpTo(10);
      expect(r.map((x) => `${x.type} ${x.from}-${x.to}`)).toEqual([
        'block_review 1-5',
        'block_review 6-10',
        'cumulative_review 1-10'
      ]);
    });

    it('adds only a block at fifteen — cumulative is every ten', () => {
      const r = requirementsUpTo(15).slice(-1);
      expect(r[0]).toMatchObject({ type: 'block_review', from: 11, to: 15 });
    });

    it('adds block 16-20 and cumulative 1-20 at twenty', () => {
      const r = requirementsUpTo(20).slice(-2);
      expect(r[0]).toMatchObject({ type: 'block_review', from: 16, to: 20 });
      expect(r[1]).toMatchObject({ type: 'cumulative_review', from: 1, to: 20 });
    });
  });

  describe('الحجب والانتقال', () => {
    it('moves on freely below the first milestone', () => {
      const s = sardStatus({ memorizedParts: [1, 2, 3, 4] });
      expect(s.isBlocked).toBe(false);
      expect(s.nextJuz).toBe(5);
      expect(s.partsToNextMilestone).toBe(1);
    });

    it('blocks at five until the 1-5 block is recited', () => {
      const s = sardStatus({ memorizedParts: [1, 2, 3, 4, 5] });
      expect(s.isBlocked).toBe(true);
      expect(s.nextJuz).toBeNull();
      expect(s.blockedBy).toMatchObject({ type: 'block_review', from: 1, to: 5 });
    });

    it('unblocks to juz six once the block passes', () => {
      const s = sardStatus({
        memorizedParts: [1, 2, 3, 4, 5],
        reviews: [block(1, 5)]
      });
      expect(s.isBlocked).toBe(false);
      expect(s.nextJuz).toBe(6);
    });

    it('at ten asks for 6-10 first, then the cumulative 1-10', () => {
      const parts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

      const afterFirstBlock = sardStatus({
        memorizedParts: parts,
        reviews: [block(1, 5)]
      });
      expect(afterFirstBlock.blockedBy)
        .toMatchObject({ type: 'block_review', from: 6, to: 10 });

      const afterSecondBlock = sardStatus({
        memorizedParts: parts,
        reviews: [block(1, 5), block(6, 10)]
      });
      expect(afterSecondBlock.blockedBy)
        .toMatchObject({ type: 'cumulative_review', from: 1, to: 10 });

      const done = sardStatus({
        memorizedParts: parts,
        reviews: [block(1, 5), block(6, 10), cumulative(10)]
      });
      expect(done.isBlocked).toBe(false);
      expect(done.nextJuz).toBe(11);
    });

    it('ignores a review that does not match a required range', () => {
      const s = sardStatus({
        memorizedParts: [1, 2, 3, 4, 5],
        reviews: [block(2, 6)] // نطاق غير مطلوب
      });
      expect(s.isBlocked).toBe(true);
    });

    it('needs an unbroken run — juz 1 missing means no milestone yet', () => {
      const s = sardStatus({ memorizedParts: [2, 3, 4, 5, 6] });
      expect(s.memorizedUpTo).toBe(0);
      expect(s.milestones).toEqual([]);
      expect(s.nextJuz).toBe(1);
    });

    it('ends the path after the thirtieth juz', () => {
      const parts = Array.from({ length: 30 }, (_, i) => i + 1);
      const reviews = [];
      for (let m = 5; m <= 30; m += 5) {
        reviews.push(block(m - 4, m));
        if (m % 10 === 0) reviews.push(cumulative(m));
      }
      const s = sardStatus({ memorizedParts: parts, reviews });
      expect(s.isBlocked).toBe(false);
      expect(s.nextJuz).toBeNull();
      expect(s.nextAction).toContain('أتمّ الثلاثين');
    });
  });
});
