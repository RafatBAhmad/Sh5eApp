const {
  sardStatus, requirementsUpTo, consecutiveFromFirst,
  consecutiveFromLast, memorizationDirection, priorSardReviews
} = require('../src/utils/sardPlan');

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

    // التراكمي يجمع كل ما حُفظ حتى الآن، ويتكرّر مع كل كتلة من العاشر
    // فصاعداً: 1-10 ثم 1-15 ثم 1-20 … (وكان عند كل عشرة فقط)
    it('adds a block then a cumulative at fifteen', () => {
      const r = requirementsUpTo(15).slice(-2);
      expect(r[0]).toMatchObject({ type: 'block_review', from: 11, to: 15 });
      expect(r[1]).toMatchObject({ type: 'cumulative_review', from: 1, to: 15 });
    });

    it('adds block 16-20 and cumulative 1-20 at twenty', () => {
      const r = requirementsUpTo(20).slice(-2);
      expect(r[0]).toMatchObject({ type: 'block_review', from: 16, to: 20 });
      expect(r[1]).toMatchObject({ type: 'cumulative_review', from: 1, to: 20 });
    });
  });

  describe('من يحفظ من الجزء الثلاثين نزولاً', () => {
    const from30 = (count) =>
      Array.from({ length: count }, (_, i) => 30 - i);

    it('reads the direction from what he has memorized', () => {
      expect(consecutiveFromLast([30, 29, 28])).toBe(3);
      expect(consecutiveFromLast([30, 28])).toBe(1);
      expect(memorizationDirection(from30(15))).toBe('desc');
      expect(memorizationDirection([1, 2, 3])).toBe('asc');
      // لا محفوظ بعد → الافتراض صعوداً
      expect(memorizationDirection([])).toBe('asc');
    });

    it('orders the milestones the way he memorized them', () => {
      const s = sardStatus({ memorizedParts: from30(15) });
      expect(s.direction).toBe('desc');
      expect(s.memorizedUpTo).toBe(15);
      expect(s.milestones.map((m) => `${m.from}-${m.to}`)).toEqual([
        '26-30', '21-25', '21-30', '16-20', '16-30'
      ]);
    });

    it('asks for the juz below his last, not the first', () => {
      const s = sardStatus({
        memorizedParts: from30(15),
        reviews: [
          { kind: 'block_review', from: 26, to: 30 },
          { kind: 'block_review', from: 21, to: 25 },
          { kind: 'cumulative_review', from: 21, to: 30 },
          { kind: 'block_review', from: 16, to: 20 },
          { kind: 'cumulative_review', from: 16, to: 30 }
        ]
      });
      expect(s.isBlocked).toBe(false);
      expect(s.nextJuz).toBe(15);
    });

    it('blocks him on the pending sard just like anyone else', () => {
      const none = sardStatus({ memorizedParts: from30(15) });
      expect(none.isBlocked).toBe(true);
      expect(none.blockedBy).toMatchObject({ from: 26, to: 30 });

      // بعد سرد أول كتلة يصير المستحقّ ما يليها في اتجاهه
      const after = sardStatus({
        memorizedParts: from30(15),
        reviews: [{ kind: 'block_review', from: 26, to: 30 }]
      });
      expect(after.blockedBy).toMatchObject({ from: 21, to: 25 });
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
      expect(s.blockedBy).toMatchObject({ type: 'block_review', from: 1, to: 5 });
      // المساران مستقلّان: السرد المستحق لا يُخفي جزء الحفظ التالي
      expect(s.nextJuz).toBe(6);
      expect(s.nextMemorizationAction).toContain('الجزء 6');
      expect(s.nextSardAction).toContain('1–5');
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
        // التراكمي مع كل كتلة من العاشر فصاعداً (1-10، 1-15، 1-20…)
        if (m >= 10) reviews.push(cumulative(m));
      }
      const s = sardStatus({ memorizedParts: parts, reviews });
      expect(s.isBlocked).toBe(false);
      expect(s.nextJuz).toBeNull();
      expect(s.nextAction).toContain('أتمّ الثلاثين');
    });
  });

  describe('السرد قبل الانضمام', () => {
    it('credits a block fully covered by the prior sard', () => {
      expect(priorSardReviews([1, 2, 3, 4, 5])).toEqual([
        { kind: 'block_review', from: 1, to: 5 }
      ]);
    });

    it('credits nothing when the block is incomplete', () => {
      expect(priorSardReviews([1, 2, 3, 4])).toEqual([]);
      expect(priorSardReviews([])).toEqual([]);
    });

    it('credits the cumulative once its whole range is covered', () => {
      const ten = Array.from({ length: 10 }, (_, i) => i + 1);
      expect(priorSardReviews(ten)).toEqual([
        { kind: 'block_review', from: 1, to: 5 },
        { kind: 'block_review', from: 6, to: 10 },
        { kind: 'cumulative_review', from: 1, to: 10 }
      ]);
    });

    it('credits the same block whichever way he memorizes', () => {
      // الكتل الخماسية واحدة في الاتجاهين (1–5 … 26–30)، وإنما يختلف
      // التراكمي: الصاعد من الأول، والنازل إلى الثلاثين
      const parts = [26, 27, 28, 29, 30];
      const block = { kind: 'block_review', from: 26, to: 30 };
      expect(priorSardReviews(parts, 'desc')).toEqual([block]);
      expect(priorSardReviews(parts, 'asc')).toEqual([block]);

      const half = Array.from({ length: 15 }, (_, i) => 16 + i);
      expect(priorSardReviews(half, 'desc')).toContainEqual(
        { kind: 'cumulative_review', from: 16, to: 30 }
      );
      expect(priorSardReviews(half, 'asc')).not.toContainEqual(
        expect.objectContaining({ kind: 'cumulative_review' })
      );
    });

    it('spares the student a sard he already did before the app', () => {
      const memorized = Array.from({ length: 10 }, (_, i) => i + 1);
      const blocked = sardStatus({ memorizedParts: memorized });
      expect(blocked.isBlocked).toBe(true);

      const spared = sardStatus({
        memorizedParts: memorized,
        reviews: priorSardReviews(memorized)
      });
      expect(spared.isBlocked).toBe(false);
      expect(spared.completedCount).toBe(3);
      expect(spared.nextJuz).toBe(11);
    });
  });
});
