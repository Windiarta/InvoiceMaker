import 'dotenv/config';
import express from 'express';
import {
  ButtonStyleTypes,
  InteractionResponseFlags,
  InteractionResponseType,
  InteractionType,
  MessageComponentTypes,
  verifyKeyMiddleware,
} from 'discord-interactions';
import { getRandomEmoji, DiscordRequest } from './utils.js';
import { getShuffledOptions, getResult } from './game.js';
import { buildInvoiceHtml, renderHtmlToPng, renderHtmlToPdf } from './invoice.js';
import { randomUUID } from 'crypto';

// Create an express app
const app = express();
// Get port, or default to 3000
const PORT = process.env.PORT || 3000;
// To keep track of our active games
const activeGames = {};
// To keep track of invoice data between modal and button press
const activeInvoices = {};

/**
 * Interactions endpoint URL where Discord will send HTTP requests
 * Parse request body and verifies incoming requests using discord-interactions package
 */
app.post('/interactions', verifyKeyMiddleware(process.env.PUBLIC_KEY), async function (req, res) {
  // Interaction id, type and data
  const { id, type, data } = req.body;

  /**
   * Handle verification requests
   */
  if (type === InteractionType.PING) {
    return res.send({ type: InteractionResponseType.PONG });
  }

  /**
   * Handle slash command requests
   * See https://discord.com/developers/docs/interactions/application-commands#slash-commands
   */
  if (type === InteractionType.APPLICATION_COMMAND) {
    const { name } = data;

    // "test" command
    if (name === 'test') {
      // Send a message into the channel where command was triggered from
      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              // Fetches a random emoji to send from a helper function
              content: `hello world ${getRandomEmoji()}`
            }
          ]
        },
      });
    }

    // "invoice" command -> parse input options directly (no modal)
    if (name === 'invoice') {
      try {
        const opts = Object.fromEntries((data.options || []).map(o => [o.name, o.value]));
        const itemsText = String(opts.items || '');
        const dp = 0;
        let total = 0;
        const note = typeof opts.note === 'string' ? opts.note : '';
        const recipient = typeof opts.recipient === 'string' ? opts.recipient : '';

        // itemsText format: "nama|jumlah|harga; nama2|jumlah|harga; ..."
        const items = [];
        for (let chunk of itemsText.split(';')) {
          const line = chunk.trim();
          if (!line) continue;
          const parts = line.split('|').map(s => s.trim());
          if (parts.length >= 3) {
            const [name, qtyStr, priceStr] = parts;
            const quantity = Number(qtyStr.replace(/[^0-9.\-]/g, '')) || 0;
            const price = Number(priceStr.replace(/[^0-9.\-]/g, '')) || 0;
            if (name && quantity > 0 && price >= 0) items.push({ name, quantity, price });
          }
        }

        const subtotal = items.reduce((acc, it) => acc + it.quantity * it.price, 0);
        total = subtotal;

        const invoiceId = id; // internal tracker for interaction flow
        const invoiceUuid = randomUUID(); // display ID for invoice document
        activeInvoices[invoiceId] = { userId: (req.body.member?.user?.id || req.body.user?.id), items, dp, subtotal, total, createdAt: Date.now(), note, recipient, invoiceUuid };

        const summary = `ID: ${invoiceUuid}\n${recipient ? `Penerima: ${recipient}\n` : ''}Items: ${items.length}\nSubtotal: ${subtotal.toLocaleString('id-ID')}\nTotal: ${total.toLocaleString('id-ID')}${note ? `\nCatatan: ${note}` : ''}`;
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              { type: MessageComponentTypes.TEXT_DISPLAY, content: summary },
              {
                type: MessageComponentTypes.ACTION_ROW,
                components: [
                  { type: MessageComponentTypes.BUTTON, custom_id: `invoice_make_${invoiceId}`, label: 'Buat Invoice', style: ButtonStyleTypes.PRIMARY },
                ],
              },
            ],
          },
        });
      } catch (e) {
        console.error('Failed to parse invoice options:', e);
        return res.send({ type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE, data: { content: 'Format input tidak valid. Gunakan: nama|jumlah|harga; ...', flags: InteractionResponseFlags.EPHEMERAL } });
      }
    }

    console.error(`unknown command: ${name}`);
    return res.status(400).json({ error: 'unknown command' });
  }

  /**
   * Handle modal submissions
   */
  if (type === InteractionType.MODAL_SUBMIT) {
    const { data } = req.body;
    const modalId = data.custom_id;
    // Interaction context
    const context = req.body.context;
    const userId = context === 0 ? req.body.member.user.id : req.body.user.id;

    if (modalId === 'invoice_modal') {
      // Extract values
      let itemsRaw = '';
      let dpRaw = '';
      let totalRaw = '';
      for (let row of data.components) {
        const input = row.components[0];
        if (input.custom_id === 'items') itemsRaw = input.value || '';
        if (input.custom_id === 'dp') dpRaw = input.value || '';
        if (input.custom_id === 'total') totalRaw = input.value || '';
      }

      // Parse items: lines of "name | qty | price"
      const items = [];
      const lines = (itemsRaw || '').split(/\r?\n/).filter((l) => l.trim().length > 0);
      for (let line of lines) {
        const parts = line.split('|').map((s) => s.trim());
        if (parts.length >= 3) {
          const [name, qtyStr, priceStr] = parts;
          const quantity = Number(qtyStr.replace(/[^0-9.\-]/g, '')) || 0;
          const price = Number(priceStr.replace(/[^0-9.\-]/g, '')) || 0;
          if (name && quantity > 0 && price >= 0) {
            items.push({ name, quantity, price });
          }
        }
      }

      const dp = Number((dpRaw || '0').replace(/[^0-9.\-]/g, '')) || 0;
      // Compute subtotal
      const subtotal = items.reduce((acc, it) => acc + it.quantity * it.price, 0);
      let total = Number((totalRaw || '0').replace(/[^0-9.\-]/g, ''));
      if (!total || total <= 0) total = subtotal; // default to subtotal

      const invoiceId = req.body.id; // use this interaction id
      activeInvoices[invoiceId] = {
        userId,
        items,
        dp,
        subtotal,
        total,
        createdAt: Date.now(),
      };

      const summary = `Invoice untuk <@${userId}>\nItems: ${items.length}\nSubtotal: ${subtotal.toLocaleString('id-ID')}\nDP: ${dp.toLocaleString('id-ID')}\nTotal: ${total.toLocaleString('id-ID')}`;

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: summary,
            },
            {
              type: MessageComponentTypes.ACTION_ROW,
              components: [
                {
                  type: MessageComponentTypes.BUTTON,
                  custom_id: `invoice_make_${invoiceId}`,
                  label: 'Buat Invoice',
                  style: ButtonStyleTypes.PRIMARY,
                },
              ],
            },
          ],
        },
      });
    }
  }

  /**
   * Handle button clicks for invoice generation
   */
  if (type === InteractionType.MESSAGE_COMPONENT) {
    const componentId = req.body.data?.custom_id;
    console.log('MESSAGE_COMPONENT received:', componentId);
    if (componentId && componentId.startsWith('invoice_make_')) {
      const invoiceId = componentId.replace('invoice_make_', '');
      const stored = activeInvoices[invoiceId];
      if (!stored) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: 'Data invoice tidak ditemukan atau sudah kadaluarsa. Buat ulang dengan /invoice.',
          },
        });
      }

      // Acknowledge quickly
      await res.send({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: {},
      });

      try {
        const html = await buildInvoiceHtml(stored);
        const pngBuffer = await renderHtmlToPng(html, { width: 900, height: 1280 });
        const pdfBuffer = await renderHtmlToPdf(html, { format: 'A4' });

        // Send follow-up message with attachments using webhook
        const endpoint = `webhooks/${process.env.APP_ID}/${req.body.token}`;

        // Use native FormData/Blob in Node 18
        const form = new FormData();
        form.append('payload_json', JSON.stringify({
          content: 'Invoice berhasil dibuat. Unduh berkas terlampir.',
        }));
        form.append('files[0]', new Blob([pngBuffer], { type: 'image/png' }), 'invoice.png');
        form.append('files[1]', new Blob([new TextEncoder().encode(html)], { type: 'text/html' }), 'invoice.html');
        form.append('files[2]', new Blob([pdfBuffer], { type: 'application/pdf' }), 'invoice.pdf');

        await fetch('https://discord.com/api/v10/' + endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bot ${process.env.DISCORD_TOKEN}`,
          },
          body: form,
        });
      } catch (err) {
        console.error('Failed to build/send invoice:', err);
        const endpoint = `webhooks/${process.env.APP_ID}/${req.body.token}`;
        await DiscordRequest(endpoint, {
          method: 'POST',
          body: { content: 'Gagal membuat invoice. Silakan coba lagi.' },
        });
      } finally {
        delete activeInvoices[invoiceId];
      }

      return;
    }
  }

  console.error('unknown interaction type', type);
  return res.status(400).json({ error: 'unknown interaction type' });
});

app.listen(PORT, () => {
  console.log('Listening on port', PORT);
});
