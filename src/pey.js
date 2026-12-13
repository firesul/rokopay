// Cliente e integración con API de Pey (CoDi) + Webhooks + Fallback Demo
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Webhook } = require('standardwebhooks');

const PEY_BASE_URL = 'https://api.pey.mx';
const PEY_TIMEOUT_MS = 10000;
const MAX_ORDERS = 1000;
const ORDER_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_WEBHOOK_IDS = 2000;

function createHttpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function mapUpstreamStatus(status) {
  if (status === 504) return 504;
  if (status >= 400 && status < 500 && status !== 401 && status !== 403) {
    return status;
  }
  return 502;
}

async function fetchPey(url, options = {}) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(PEY_TIMEOUT_MS)
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw createHttpError('Tiempo de espera agotado al conectar con Pey', 504);
    }
    throw createHttpError('No se pudo conectar con el servicio de Pey', 502);
  }
}

async function parseResponseJson(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

class PeyService {
  constructor() {
    this.apiKey = (process.env.PEY_API_KEY || '').trim();
    this.bankAccountId = (process.env.PEY_BANK_ACCOUNT_ID || '').trim();
    this.webhookSecret = (process.env.PEY_WEBHOOK_SECRET || '').trim();
    this.isDemoMode =
      !this.apiKey ||
      String(process.env.DEMO_MODE || '').toLowerCase() === 'true';

    // Almacén acotado en memoria de cobros pendientes/pagados e idempotencia de webhooks
    this.orders = new Map();
    this.processedWebhookIds = new Set();
  }

  _pruneOrders(now = Date.now()) {
    for (const [key, order] of this.orders) {
      if (now - (order.createdAt || 0) > ORDER_TTL_MS) {
        this.orders.delete(key);
      }
    }
  }

  _setOrder(id, order) {
    if (!id) return;
    this._pruneOrders();
    if (this.orders.has(id)) {
      this.orders.delete(id);
    }
    while (this.orders.size >= MAX_ORDERS) {
      const oldestKey = this.orders.keys().next().value;
      if (oldestKey === undefined) break;
      this.orders.delete(oldestKey);
    }
    this.orders.set(id, order);
  }

  _recordWebhookId(webhookId) {
    if (!webhookId) return;
    this.processedWebhookIds.add(webhookId);
    while (this.processedWebhookIds.size > MAX_WEBHOOK_IDS) {
      const oldest = this.processedWebhookIds.values().next().value;
      if (oldest === undefined) break;
      this.processedWebhookIds.delete(oldest);
    }
  }

  getModeInfo() {
    return {
      mode: this.isDemoMode ? 'demo' : 'live',
      hasApiKey: Boolean(this.apiKey),
      hasBankAccountId: Boolean(this.bankAccountId),
      hasWebhookSecret: Boolean(this.webhookSecret)
    };
  }

  /**
   * Crea un QR CoDi en Pey (o un QR de simulación si está en modo Demo).
   */
  async createCodiQr({ amount, concept, metadata }) {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw createHttpError('Monto inválido', 400);
    }
    const cleanConcept = String(concept || 'RokoPay - Cancion')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 40) || 'RokoPay - Cancion';
    const numRef = String(Math.floor(100000 + Math.random() * 900000));

    if (this.isDemoMode) {
      const codiQrId = `demo_${crypto.randomBytes(6).toString('hex')}`;
      const qrPayload = JSON.stringify({
        type: 'CODI_DEMO_ROKOPAY',
        id: codiQrId,
        amount: numericAmount,
        concept: cleanConcept,
        numRef
      });
      const qrImage = await QRCode.toDataURL(qrPayload, {
        width: 300,
        margin: 2,
        color: { dark: '#0b0b14', light: '#ffffff' }
      });

      const order = {
        id: codiQrId,
        type: 'qr',
        amount: numericAmount,
        concept: cleanConcept,
        numRef,
        status: 'PENDING',
        metadata,
        qrImage,
        qrString: qrPayload,
        createdAt: Date.now(),
        mode: 'demo'
      };
      this._setOrder(codiQrId, order);
      return order;
    }

    const payloadBody = {
      amount: numericAmount,
      concept: cleanConcept,
      expiration: 3600,
      numRef,
      generateImage: true,
      metadata
    };
    if (this.bankAccountId) {
      payloadBody.bankAccountId = this.bankAccountId;
    }

    const res = await fetchPey(`${PEY_BASE_URL}/codi/qr`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payloadBody)
    });

    const data = await parseResponseJson(res);
    if (!res.ok) {
      throw createHttpError(
        data?.message || data?.error || `Pey API error (${res.status})`,
        mapUpstreamStatus(res.status)
      );
    }
    if (!data || typeof data !== 'object' || !data.id) {
      throw createHttpError('Respuesta inválida de Pey al generar QR CoDi', 502);
    }

    const rawQr = data.qrImage || '';
    const qrImage =
      rawQr && !rawQr.startsWith('data:')
        ? `data:image/png;base64,${rawQr}`
        : rawQr;

    const order = {
      id: data.id,
      type: 'qr',
      amount: numericAmount,
      concept: cleanConcept,
      numRef,
      status: 'PENDING',
      metadata,
      qrImage,
      qrString: data.qrString,
      createdAt: Date.now(),
      mode: 'live'
    };
    this._setOrder(data.id, order);
    return order;
  }

  /**
   * Crea una Notificación Push CoDi a un celular de 10 dígitos (o simulación en Demo).
   */
  async createCodiPush({ amount, phoneNumber, concept, metadata }) {
    const cleanPhone = String(phoneNumber || '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(cleanPhone)) {
      throw createHttpError('Ingresa un número celular válido de 10 dígitos', 400);
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw createHttpError('Monto inválido', 400);
    }
    const cleanConcept = String(concept || 'RokoPay - Cancion')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 40) || 'RokoPay - Cancion';
    const numRef = String(Math.floor(100000 + Math.random() * 900000));

    if (this.isDemoMode) {
      const txId = `demo_pn_${crypto.randomBytes(6).toString('hex')}`;
      const order = {
        id: txId,
        codiId: `0000000000${numRef}0000`,
        type: 'pn',
        phoneNumber: cleanPhone,
        amount: numericAmount,
        concept: cleanConcept,
        numRef,
        status: 'PENDING',
        metadata,
        createdAt: Date.now(),
        mode: 'demo'
      };
      this._setOrder(txId, order);
      return order;
    }

    const payloadBody = {
      amount: numericAmount,
      phoneNumber: cleanPhone,
      concept: cleanConcept,
      expiration: 360,
      numRef,
      metadata
    };
    if (this.bankAccountId) {
      payloadBody.bankAccountId = this.bankAccountId;
    }

    const res = await fetchPey(`${PEY_BASE_URL}/codi/pn`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payloadBody)
    });

    const data = await parseResponseJson(res);
    if (!res.ok) {
      throw createHttpError(
        data?.message || data?.error || `Pey Push API error (${res.status})`,
        mapUpstreamStatus(res.status)
      );
    }

    const txId = data?.transactionId || data?.id;
    if (!txId) {
      throw createHttpError('Respuesta inválida de Pey al enviar notificación CoDi', 502);
    }

    const order = {
      id: txId,
      codiId: data.codiId || null,
      type: 'pn',
      phoneNumber: cleanPhone,
      amount: numericAmount,
      concept: cleanConcept,
      numRef,
      status: 'PENDING',
      metadata,
      createdAt: Date.now(),
      mode: 'live'
    };
    this._setOrder(txId, order);
    return order;
  }

  /**
   * Consulta el estado de un cobro CoDi (QR o Push Notification).
   */
  async checkQrStatus(orderId) {
    const order = this.orders.get(orderId);
    if (!order) return null;
    if (order.status === 'PAID' || order.mode === 'demo') {
      return order;
    }

    try {
      const endpoint =
        order.type === 'pn'
          ? `${PEY_BASE_URL}/transaction/${encodeURIComponent(orderId)}`
          : `${PEY_BASE_URL}/transaction/codi/qr/${encodeURIComponent(orderId)}`;
      const res = await fetchPey(endpoint, {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      });
      if (res.ok) {
        const txData = await parseResponseJson(res);
        if (txData && typeof txData === 'object') {
          if (order.type === 'pn') {
            if (txData.status === 'PAID') {
              order.status = 'PAID';
              order.transactionId = txData.id || orderId;
              order.paidAt = txData.datePaid || new Date().toISOString();
            }
          } else {
            const txs = Array.isArray(txData) ? txData : txData.transactions || [txData];
            const paidTx = txs.find((t) => t && t.status === 'PAID');
            if (paidTx) {
              order.status = 'PAID';
              order.transactionId = paidTx.id || paidTx.transactionId || orderId;
              order.paidAt = paidTx.datePaid || new Date().toISOString();
            }
          }
        }
      }
    } catch (err) {
      console.error('Error polling Pey status:', err.message);
    }

    return order;
  }

  markOrderPaid(orderId, transactionId) {
    if (!orderId) return null;
    const order = this.orders.get(orderId);
    if (!order) return null;
    if (order.status === 'PAID') {
      return { order, alreadyPaid: true };
    }
    order.status = 'PAID';
    order.transactionId = transactionId || `tx_${Date.now()}`;
    order.paidAt = new Date().toISOString();
    return { order, alreadyPaid: false };
  }

  /**
   * Recupera y registra un cobro pagado desde un webhook cuando el servidor se reinició
   * o el pedido ya había sido desalojado de memoria.
   */
  recoverPaidOrder({ id, orderId, type = 'qr', transactionId, amount, concept, numRef, metadata }) {
    const resolvedId = id || orderId;
    let rawMeta = metadata?.externalMetadata !== undefined ? metadata.externalMetadata : metadata;
    if (typeof rawMeta === 'string') {
      try {
        rawMeta = JSON.parse(rawMeta);
      } catch (_) {
        rawMeta = null;
      }
    }
    if (!resolvedId || !rawMeta || typeof rawMeta !== 'object') return null;

    const hasSongData = Boolean(
      (typeof rawMeta.title === 'string' && rawMeta.title.trim()) ||
      (typeof rawMeta.youtubeId === 'string' && rawMeta.youtubeId.trim()) ||
      (typeof rawMeta.songId === 'string' && rawMeta.songId.trim())
    );
    if (!hasSongData) return null;

    const existing = this.orders.get(resolvedId);
    if (existing) {
      return this.markOrderPaid(resolvedId, transactionId || resolvedId);
    }

    const parsedAmount = Number(amount);
    const safeAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0.01;
    const title = String(rawMeta.title || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 60);

    const order = {
      id: String(resolvedId),
      type,
      amount: safeAmount,
      concept: (concept || (title ? `RokoPay: ${title}` : 'RokoPay - Recuperado')).slice(0, 40),
      numRef: numRef || null,
      status: 'PAID',
      transactionId: String(transactionId || resolvedId),
      paidAt: new Date().toISOString(),
      metadata: {
        songId: rawMeta.songId,
        title: rawMeta.title,
        artist: rawMeta.artist,
        youtubeId: rawMeta.youtubeId,
        coverColor: rawMeta.coverColor,
        requestedBy: rawMeta.requestedBy,
        priority: rawMeta.priority === true || rawMeta.priority === 'true',
        room: rawMeta.room || 'astralx'
      },
      createdAt: Date.now(),
      mode: this.isDemoMode ? 'demo' : 'live',
      recovered: true
    };
    this._setOrder(order.id, order);
    return { order, alreadyPaid: false, recovered: true };
  }

  /**
   * Verifica firma Standard Webhooks y controla idempotencia con webhook-id.
   */
  verifyWebhook(rawBody, headers) {
    const webhookId = headers['webhook-id'];
    if (webhookId && this.processedWebhookIds.has(webhookId)) {
      return { duplicate: true, event: null };
    }

    let event;
    if (this.webhookSecret) {
      const wh = new Webhook(this.webhookSecret);
      event = wh.verify(rawBody, headers);
    } else {
      event = JSON.parse(rawBody);
    }

    if (!event || typeof event !== 'object') {
      throw new Error('Invalid webhook event payload');
    }

    if (webhookId) {
      this._recordWebhookId(webhookId);
    }
    return { duplicate: false, event };
  }
}

module.exports = { PeyService };
