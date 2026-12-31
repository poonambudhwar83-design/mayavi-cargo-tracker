module.exports = {
  serverExternalPackages: ['@e965/xlsx','@sparticuz/chromium','puppeteer-core','tesseract.js','tesseract.js-core','wasm-feature-detect','bmp-js','pdfjs-dist'],
  outputFileTracingIncludes: {
    '/api/eici-bill': ['./node_modules/pdfjs-dist/legacy/build/**/*','./node_modules/pdfjs-dist/standard_fonts/**/*','./node_modules/pdfjs-dist/cmaps/**/*'],
    '/api/stocks-old-report-files': ['./node_modules/pdfjs-dist/legacy/build/**/*','./node_modules/pdfjs-dist/standard_fonts/**/*','./node_modules/pdfjs-dist/cmaps/**/*'],
    '/api/branch-loads/jepo-live': ['./node_modules/@sparticuz/chromium/bin/**/*'],
    '/api/cron/jepo-branches': ['./node_modules/@sparticuz/chromium/bin/**/*'],
    '/api/klm-live': [
      './node_modules/@sparticuz/chromium/bin/**/*'
    ],
    '/api/track': [
      './node_modules/@sparticuz/chromium/bin/**/*',
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ],
    '/api/browser-track': [
      './node_modules/@sparticuz/chromium/bin/**/*',
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ],
    '/api/cathay-hkg-test': [
      './node_modules/@sparticuz/chromium/bin/**/*'
    ],
    '/api/etihad-test': [
      './node_modules/@sparticuz/chromium/bin/**/*',
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ],
    '/api/etihad-alt': [
      './node_modules/@sparticuz/chromium/bin/**/*'
    ],
    '/api/etihad-champ-test': [
      './node_modules/@sparticuz/chromium/bin/**/*'
    ],
    '/api/saudia-debug': [
      './node_modules/@sparticuz/chromium/bin/**/*',
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ],
    '/api/cron/refresh': [
      './node_modules/@sparticuz/chromium/bin/**/*',
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ],
    '/api/saudia-screenshot': [
      './node_modules/tesseract.js/**/*',
      './node_modules/tesseract.js-core/**/*',
      './node_modules/wasm-feature-detect/**/*',
      './node_modules/bmp-js/**/*'
    ]
  }
};
