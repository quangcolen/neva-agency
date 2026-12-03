// All business settings in one place. Override with environment variables.
const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  baseUrl: (env.BASE_URL || env.RENDER_EXTERNAL_URL || env.RAILWAY_PUBLIC_DOMAIN && `https://${env.RAILWAY_PUBLIC_DOMAIN}` || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ""),
  siteName: env.SITE_NAME || 'NEVA AGENCY',
  jwtSecret: env.JWT_SECRET || 'dev-secret-change-me',
  adminEmail: (env.ADMIN_EMAIL || '').toLowerCase(),

  // AI provider: "mock" (demo, no cost) or "replicate".
  provider: env.AI_PROVIDER || 'mock',
  replicateToken: env.REPLICATE_API_TOKEN || '',
  // Replicate model per kind ("owner/name" or "owner/name:version"). Change to the models you choose.
  replicateModels: {
    motion: env.REPLICATE_MODEL_MOTION || 'wan-video/wan-2.2-animate-animation',
    t2v: env.REPLICATE_MODEL_T2V || 'wan-video/wan-2.2-t2v-fast',
    i2v: env.REPLICATE_MODEL_I2V || 'wan-video/wan-2.2-i2v-fast',
    upscale: env.REPLICATE_MODEL_UPSCALE || 'topazlabs/video-upscale',
  },

  signupBonus: Number(env.SIGNUP_BONUS || 2),          // free credits on register
  referralRate: Number(env.REFERRAL_RATE || 0.1),      // commission share of credits bought by invitees
  maxImageMB: 10,
  maxVideoMB: 100,
  maxBatch: 10,

  // Credit cost per video type
  kinds: {
    motion: { label: 'Chuyển động theo video mẫu', cost: 1, typicalMinutes: 5 },
    t2v: { label: 'Chữ → video', cost: 1, typicalMinutes: 3 },
    i2v: { label: 'Ảnh → video', cost: 1, typicalMinutes: 3 },
    upscale: { label: 'Nâng chất lượng', cost: 1, typicalMinutes: 4 },
  },

  // Credit packages (VND)
  packages: [
    { id: 'p5', credits: 5, price: 49000 },
    { id: 'p20', credits: 20, price: 179000, tag: 'Phổ biến' },
    { id: 'p50', credits: 50, price: 399000, tag: 'Tiết kiệm 20%' },
  ],

  // Bank transfer via VietQR (img.vietqr.io). Payments confirmed by a bank webhook (e.g. SePay/Casso).
  bank: {
    bin: env.BANK_BIN || '970422',            // e.g. MB Bank
    account: env.BANK_ACCOUNT || '0000000000',
    accountName: env.BANK_ACCOUNT_NAME || 'NGUYEN VAN A',
  },
  paymentWebhookKey: env.PAYMENT_WEBHOOK_KEY || 'dev-webhook-key',
  orderTtlMinutes: 30,

  supportUrl: env.SUPPORT_URL || '',
  communityUrl: env.COMMUNITY_URL || '',
};
