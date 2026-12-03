/**
 * Cut screen validation tests - T13B
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderCutScreen } from '../src/screens/cut';

describe('Cut screen validation', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => {
    document.body.removeChild(root);
  });

  async function fillForm(amount: string, currency: string, memo: string, creditor: string, debtor: string) {
    (document.getElementById('f-amount') as HTMLInputElement).value = amount;
    (document.getElementById('f-currency') as HTMLInputElement).value = currency;
    (document.getElementById('f-memo') as HTMLInputElement).value = memo;
    (document.getElementById('f-creditor') as HTMLInputElement).value = creditor;
    (document.getElementById('f-debtor') as HTMLInputElement).value = debtor;
  }

  async function clickCut() {
    const btn = document.getElementById('btn-cut') as HTMLButtonElement;
    btn.click();
    await new Promise(resolve => setTimeout(resolve, 50));
  }

  function getErrorText(field: string): string {
    return document.getElementById(`error-${field}`)?.textContent || '';
  }

  it('shows error for empty amount', async () => {
    await renderCutScreen(root);
    await fillForm('', 'USD', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('amount')).toContain('required');
  });

  it('shows error for amount 100000 (over 9999)', async () => {
    await renderCutScreen(root);
    await fillForm('100000', 'USD', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('amount')).toContain('between 1 and 9999');
  });

  it('shows error for amount 0', async () => {
    await renderCutScreen(root);
    await fillForm('0', 'USD', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('amount')).toContain('between 1 and 9999');
  });

  it('shows error for negative amount', async () => {
    await renderCutScreen(root);
    await fillForm('-5', 'USD', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('amount')).toContain('between 1 and 9999');
  });

  it('shows error for decimal amount', async () => {
    await renderCutScreen(root);
    await fillForm('1.5', 'USD', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('amount')).toContain('whole number');
  });

  it('shows error for blank memo', async () => {
    await renderCutScreen(root);
    await fillForm('50', 'USD', '', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('memo')).toContain('1-80 characters');
  });

  it('shows error for blank currency', async () => {
    await renderCutScreen(root);
    await fillForm('50', '', 'Test', 'Alice', 'Bob');
    await clickCut();

    expect(getErrorText('currency')).toContain('1-8 characters');
  });

  it('shows error for blank creditor', async () => {
    await renderCutScreen(root);
    await fillForm('50', 'USD', 'Test', '', 'Bob');
    await clickCut();

    expect(getErrorText('creditor')).toContain('1-30 characters');
  });

  it('shows error for blank debtor', async () => {
    await renderCutScreen(root);
    await fillForm('50', 'USD', 'Test', 'Alice', '');
    await clickCut();

    expect(getErrorText('debtor')).toContain('1-30 characters');
  });

  it('demo button fills valid values', async () => {
    await renderCutScreen(root);
    
    const demoBtn = document.getElementById('btn-demo') as HTMLButtonElement;
    demoBtn.click();

    expect((document.getElementById('f-amount') as HTMLInputElement).value).toBe('50');
    expect((document.getElementById('f-currency') as HTMLInputElement).value).toBe('USD');
    expect((document.getElementById('f-memo') as HTMLInputElement).value).toBe('Lunch split');
    expect((document.getElementById('f-creditor') as HTMLInputElement).value).toBe('Alice');
    expect((document.getElementById('f-debtor') as HTMLInputElement).value).toBe('Bob');
  });

  it('valid form creates offer without errors', async () => {
    await renderCutScreen(root);
    await fillForm('100', 'USD', 'Test memo', 'Alice', 'Bob');

    await clickCut();

    // Wait for async generation
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Should not show any error
    expect(getErrorText('amount')).toBe('');
    expect(getErrorText('currency')).toBe('');
    expect(getErrorText('memo')).toBe('');
  }, 10000);
});
