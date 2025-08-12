import 'dotenv/config';
import puppeteer from 'puppeteer';
import { formatToIdr } from './utils.js';
import fs from 'fs';
import path from 'path';

export async function buildInvoiceHtml(invoice) {
  const { items, dp, subtotal, total, createdAt, note, recipient, invoiceUuid } = invoice;
  const date = new Date(createdAt || Date.now());
  const dateStr = date.toLocaleString('id-ID');
  // embed logo as data uri if exists
  let logoData = '';
  try {
    const logoPath = path.resolve(process.cwd(), 'assets', 'heeve.png');
    const logoBuffer = fs.readFileSync(logoPath);
    const base64 = logoBuffer.toString('base64');
    logoData = `data:image/png;base64,${base64}`;
  } catch {}
  const rows = items
    .map(
      (it, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(it.name)}</td>
          <td class="num">${it.quantity}</td>
          <td class="num">${formatToIdr(it.price)}</td>
          <td class="num">${formatToIdr(it.quantity * it.price)}</td>
        </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
  <html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Invoice</title>
    <style>
      :root { --bg: #ffffff; --text: #111827; --muted: #6b7280; --primary: #0f766e; --border: #e5e7eb; }
      * { box-sizing: border-box; }
      body { margin: 0; padding: 40px; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: var(--bg); color: var(--text); }
      .paper { width: 900px; margin: 0 auto; background: #fff; border: 1px solid var(--border); box-shadow: 0 10px 30px rgba(0,0,0,.06); }
      header { display: flex; justify-content: space-between; align-items: center; padding: 28px 32px; border-bottom: 2px solid var(--border); }
      .brand { display: flex; align-items: center; gap: 14px; }
      .brand img { width: 56px; height: 56px; object-fit: contain; }
      .brand h1 { margin: 0; font-size: 22px; letter-spacing: .5px; font-weight: 700; color: var(--primary); }
      .brand .title { display: flex; flex-direction: column; }
      .brand .id { margin-top: 2px; font-size: 12px; color: var(--muted); }
      .meta { text-align: right; font-size: 12px; color: var(--muted); }
      .meta strong { display:block; font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
      .meta span { display:block; font-size: 14px; color: var(--text); margin-bottom: 6px; }
      .content { padding: 24px 32px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { padding: 12px 10px; border-bottom: 1px solid var(--border); font-size: 14px; }
      th { background: #f9fafb; text-align: left; color: #111827; }
      td.num, th.num { text-align: right; }
      .totals { display: grid; grid-template-columns: 1fr 320px; gap: 16px; margin-top: 16px; }
      .note { font-size: 12px; color: var(--muted); }
      .summary { border: 1px solid var(--border); }
      .summary-row { display: grid; grid-template-columns: 1fr auto; padding: 12px 14px; }
      .summary-row.total { font-size: 18px; font-weight: 700; }
      footer { padding: 0 32px 28px; color: var(--muted); font-size: 12px; }
    </style>
  </head>
  <body>
    <div class="paper">
      <header>
        <div class="brand">
          ${logoData ? `<img src="${logoData}" alt="Logo" />` : ''}
          <div class="title">
            <h1>Invoice</h1>
            <div class="id">ID: ${escapeHtml(invoiceUuid || '')}</div>
          </div>
        </div>
        <div class="meta">
          ${recipient ? `<strong>Penerima</strong><span>${escapeHtml(recipient)}</span>` : ''}
          <strong>Tanggal</strong>
          <span>${escapeHtml(dateStr)}</span>
        </div>
      </header>
      <div class="content">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Nama Barang</th>
              <th class="num">Jumlah</th>
              <th class="num">Harga</th>
              <th class="num">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${rows || ''}
          </tbody>
        </table>
        <div class="totals">
          <div class="note">${note ? escapeHtml(note) : 'Terima kasih atas kepercayaan Anda.'}</div>
          <div class="summary">
            <div class="summary-row"><div>Subtotal</div><div>${formatToIdr(subtotal)}</div></div>
            <div class="summary-row total"><div>Total</div><div>${formatToIdr(total)}</div></div>
          </div>
        </div>
      </div>
    </div>
  </body>
  </html>`;
}

export async function renderHtmlToPng(html, viewport) {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    if (viewport && viewport.width && viewport.height) {
      await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 2 });
    }
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const element = await page.$('body > .paper');
    const buffer = element ? await element.screenshot({ type: 'png' }) : await page.screenshot({ fullPage: true, type: 'png' });
    return buffer;
  } finally {
    await browser.close();
  }
}

export async function renderHtmlToPdf(html, options = {}) {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: options.format || 'A4',
      printBackground: true,
      margin: options.margin || { top: '16mm', right: '16mm', bottom: '16mm', left: '16mm' },
      preferCSSPageSize: true,
    });
    return pdfBuffer;
  } finally {
    await browser.close();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}


