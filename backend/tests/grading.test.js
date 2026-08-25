const { createInstituteFixture, app } = require('./helpers');
const request = require('supertest');
const { scoreFromErrors, DEFAULT_RULES } = require('../src/utils/grading');

/**
 * احتساب العلامة من الأخطاء: الشيخ يعدّ الفتح والتعتّة والتنبيه،
 * والتطبيق يحسب الباقي من مئة ويحكم بالنجاح بأوزان الدار.
 */

describe('محرّك احتساب العلامة', () => {
  const rules = DEFAULT_RULES;

  it('deducts each error by its weight', () => {
    // فتحان (٥×٢) وتعتّة (٣) وتنبيه (٢) = ١٥ خصماً
    expect(scoreFromErrors({ open: 2, hesitation: 1, prompt: 1 }, rules))
      .toEqual({ score: 85, passed: true, deduction: 15 });
  });

  it('gives a hundred when nothing went wrong', () => {
    expect(scoreFromErrors({ open: 0, hesitation: 0, prompt: 0 }, rules))
      .toMatchObject({ score: 100, passed: true });
  });

  it('never falls below zero', () => {
    expect(scoreFromErrors({ open: 40 }, rules)).toMatchObject({ score: 0, passed: false });
  });

  it('tells "nothing recorded" apart from "recorded zero"', () => {
    expect(scoreFromErrors({}, rules)).toBeNull();
    expect(scoreFromErrors(null, rules)).toBeNull();
    expect(scoreFromErrors({ open: 0 }, rules)).not.toBeNull();
  });

  it('follows the institute weights, not ours', () => {
    const strict = { ...rules, openPenalty: 20, passScore: 90 };
    expect(scoreFromErrors({ open: 1 }, strict))
      .toEqual({ score: 80, passed: false, deduction: 20 });
  });

  // دارٌ تجعل التنبيه رُبعَ درجة — والكسر كان يُبتلع فيصير لا خصم
  it('honours a fractional weight', () => {
    const fine = { ...rules, promptPenalty: 0.25, passScore: 93 };
    expect(scoreFromErrors({ prompt: 3 }, fine))
      .toEqual({ score: 99.25, passed: true, deduction: 0.75 });
  });

  it('rounds away floating-point dust', () => {
    // ٣ × ٠٫١ في حساب العشريات ٠٫٣٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠٤
    const fine = { ...rules, promptPenalty: 0.1 };
    const out = scoreFromErrors({ prompt: 3 }, fine);
    expect(out.score).toBe(99.7);
    expect(out.deduction).toBe(0.3);
  });

  // وزنٌ معدوم = الدار لا تعدّ هذا النوع، فلا يخصم شيئاً مهما تكرّر
  it('deducts nothing for a kind weighted zero', () => {
    const noHesitation = { ...rules, hesitationPenalty: 0 };
    expect(scoreFromErrors({ hesitation: 9 }, noHesitation).score).toBe(100);
  });
});

describe('قاعدة العلامات في الدار', () => {
  let fx;
  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  it('is set by the institute owner', async () => {
    const res = await request(app)
      .put('/api/institutes/me/grading-rules')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passScore: 70, openPenalty: 10, hesitationPenalty: 4, promptPenalty: 1 });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.passScore).toBe(70);
    expect(res.body.data.openPenalty).toBe(10);
  });

  it('is closed to teachers', async () => {
    const res = await request(app)
      .put('/api/institutes/me/grading-rules')
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ passScore: 70 });

    expect(res.statusCode).toBe(403);
  });

  it('refuses weights outside 0..100', async () => {
    const res = await request(app)
      .put('/api/institutes/me/grading-rules')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ openPenalty: 120 });

    expect(res.statusCode).toBe(400);
  });

  it('refuses a rule that scores everything a hundred', async () => {
    const res = await request(app)
      .put('/api/institutes/me/grading-rules')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ openPenalty: 0, hesitationPenalty: 0, promptPenalty: 0, enabled: true });

    expect(res.statusCode).toBe(400);
  });
});

describe('نتيجة التسميع من عدد الأخطاء', () => {
  let fx;

  const book = async () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const res = await request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        parts: [{ partNumber: 1 }],
        scheduledDate: d.toISOString(),
        scheduledTime: '10:00'
      });
    if (!res.body?.data?._id) {
      throw new Error(`booking failed: ${JSON.stringify(res.body)}`);
    }
    return res.body.data._id;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  it('computes the score and the verdict from the counts alone', async () => {
    const id = await book();
    const res = await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ grade: 'excellent', errors: { open: 2, hesitation: 1, prompt: 1 } });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.result.score).toBe(85);
    expect(res.body.data.result.passed).toBe(true);
    expect(res.body.data.result.errors.open).toBe(2);
  });

  it('fails him when the errors sink the score below the pass mark', async () => {
    const id = await book();
    const res = await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ grade: 'fail', errors: { open: 9 } });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.result.score).toBe(55);
    expect(res.body.data.result.passed).toBe(false);
  });

  it('keeps what the listener wrote by hand above the computed score', async () => {
    const id = await book();
    const res = await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({
        passed: true,
        grade: 'good',
        score: 95,
        errors: { open: 2 }
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.result.score).toBe(95);
  });

  it('still accepts a hand-written result with no counts', async () => {
    const id = await book();
    const res = await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ passed: true, grade: 'excellent', score: 90 });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.result.score).toBe(90);
  });

  it('refuses a result with neither counts nor a verdict', async () => {
    const id = await book();
    const res = await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ grade: 'excellent' });

    expect(res.statusCode).toBe(400);
  });
});
