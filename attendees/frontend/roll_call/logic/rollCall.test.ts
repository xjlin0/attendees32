import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmMessageHtml, planRollCall, signatureUrl, type RollCallPress } from './rollCall';

const press = (over: Partial<RollCallPress>): RollCallPress => ({
  button: 'checkIn',
  checked: true,
  signatureRequiredAt: null,
  hasSignature: false,
  attendeeName: 'Abigail Lee',
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T18:00:00.000Z'));
});
afterEach(() => vi.useRealTimers());

const now = '2026-12-20T18:00:00.000Z';

describe('planRollCall', () => {
  it('records the arrival', () => {
    const plan = planRollCall(press({}));
    expect(plan.step).toBe('save');
    expect(plan.step === 'save' && plan.changes()).toEqual([['category', 9], ['start', now]]);
  });

  it('asks for a signature where the meet requires one', () => {
    const arriving = planRollCall(press({ signatureRequiredAt: 'check_in' }));
    expect(arriving).toMatchObject({ step: 'sign', title: 'Checking in Abigail Lee' });
    expect(arriving.step === 'sign' && arriving.changes('data:x')).toEqual([
      ['category', 9],
      ['start', now],
      ['encoded_file', 'data:x'],
    ]);

    const leaving = planRollCall(press({ button: 'checkOut', signatureRequiredAt: 'check_out' }));
    expect(leaving).toMatchObject({ step: 'sign', title: 'Checking out Abigail Lee' });
    expect(leaving.step === 'sign' && leaving.changes('data:x')).toEqual([['finish', now], ['encoded_file', 'data:x']]);
  });

  it('records a departure without a signature otherwise', () => {
    const plan = planRollCall(press({ button: 'checkOut', signatureRequiredAt: 'check_in' }));
    expect(plan.step === 'save' && plan.changes()).toEqual([['finish', now]]);
  });

  it('clears an arrival, asking first when a signature is at stake, and keeps the file', () => {
    const plain = planRollCall(press({ checked: false }));
    expect(plain.step).toBe('save');
    expect(plain.step === 'save' && plain.changes()).toEqual([['category', 1], ['start', null], ['finish', null]]);

    for (const over of [{ signatureRequiredAt: 'check_in' }, { hasSignature: true }]) {
      expect(planRollCall(press({ checked: false, ...over }))).toMatchObject({
        step: 'confirm',
        title: 'UNDO check-in record?',
        message: 'Clear check-in record of Abigail Lee and REMOVE signature?',
      });
    }
  });

  it('clears a departure, asking unless the signature belongs to the arrival', () => {
    const undo = (over: Partial<RollCallPress>) => planRollCall(press({ button: 'checkOut', checked: false, ...over }));
    expect(undo({ signatureRequiredAt: 'check_out' })).toMatchObject({
      step: 'confirm',
      title: 'UNDO check-out record?',
      message: 'Clear the time-out record of Abigail Lee and REMOVE signature?',
    });
    expect(undo({ hasSignature: true }).step).toBe('confirm');
    expect(undo({ hasSignature: true, signatureRequiredAt: 'check_in' }).step).toBe('save');
    const plain = undo({});
    expect(plain.step === 'save' && plain.changes()).toEqual([['finish', null]]);
  });
});

describe('confirm message', () => {
  it('escapes the name and shows the stored signature', () => {
    const html = confirmMessageHtml('Undo <b>x</b>?', 'sign/1.jpg');
    expect(html).toContain('<strong>Undo &lt;b&gt;x&lt;/b&gt;?</strong>');
    expect(html).toContain('src="/media/sign/1.jpg"');
    expect(confirmMessageHtml('Undo?', null)).toBe('<strong>Undo?</strong>');
  });

  it('leaves absolute paths alone', () => {
    expect(signatureUrl('/media/a.jpg')).toBe('/media/a.jpg');
    expect(signatureUrl('https://x/a.jpg')).toBe('https://x/a.jpg');
  });
});
