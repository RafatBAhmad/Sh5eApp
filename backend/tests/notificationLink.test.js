const { deepLinkFor } = require('../src/utils/notify');

/**
 * وجهة الضغط على الإشعار.
 * كان كل مُرسِل يضع مفتاحه الخاص والتطبيق لا يفهم إلا recitationId،
 * فكان الضغط على أكثر الإشعارات لا يفعل شيئاً.
 */
describe('Notification deep links', () => {
  it('opens the recitation it is about', () => {
    expect(deepLinkFor({ recitationId: 'abc123' })).toBe('/recitations/abc123');
  });

  it('opens the certificates screen', () => {
    expect(deepLinkFor({ certificateId: 'c1' })).toBe('/certificates');
  });

  it('opens the competitions screen', () => {
    expect(deepLinkFor({ competitionId: 'k1' })).toBe('/competitions');
  });

  it('opens the student report', () => {
    expect(deepLinkFor({ studentId: 's1', behaviorId: 'b1' }))
      .toBe('/reports/student/s1');
  });

  it('keeps an explicit link as it is', () => {
    expect(deepLinkFor({ deepLink: '/chat/dm_1_2', recitationId: 'x' }))
      .toBe('/chat/dm_1_2');
  });

  it('leaves a broadcast without a destination', () => {
    expect(deepLinkFor({ broadcast: true })).toBeNull();
    expect(deepLinkFor({})).toBeNull();
  });

  it('does not guess a screen for a print order', () => {
    // يستلمه صاحب الدار ومالك المطبعة وشاشتاهما مختلفتان — الخادم
    // يرفق الوجهة الصحيحة صراحةً في كل موضع
    expect(deepLinkFor({ orderId: 'o1' })).toBeNull();
  });
});
