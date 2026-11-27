# MAGICAL sales platform: portfolio, pricing, promotions, orders

This guide covers what was added to magical.am in November 2026, how to use the admin panel, the API, the pricing
and discount rules, and how to deploy. Christmas Mode (docs/CHRISTMAS_MODE.md) is unchanged and works with every new page.

## 1. What visitors get

| Page | What it shows |
|---|---|
| `/portfolio` | Projects with category filters. Only categories that have published projects are shown (now: Websites, Mobile apps, E-commerce, Branding, Graphic design). Device mockups: browser frame for desktop screenshots, phone frame for mobile screens. |
| `/portfolio/<slug>` | Project page: name, client, category, services, technologies, completion date, status, live link and app-store links (each one **only when it is filled in**), large hero mockup, screen galleries, lightbox (keyboard and swipe), videos, previous/next and related projects. |
| `/pricing` | Hero and conditions from the commercial offer, active offers (with real end dates and an optional live countdown), packages and services with a payment-option selector (one-time / 12 / 24 months…), monthly services, the package comparison table (`/pricing#compare` or `/pricing/compare`), and a detail dialog for every item (`/pricing#<slug>`). |
| `/order` | 4-step request: 1) category, service or package, payment option, additional services; 2) project details and files; 3) contact details and preferred contact method; 4) full summary (prices computed by the server), promo code, terms and privacy acceptance. Then a confirmation page with the order number and a personal tracking link. No online payment is taken. |
| `/order/track` | Order status for guests: via the personal link (`/order/track#t=…`, valid 180 days) or by order number + phone + email (gives a 24-hour link). Shows status steps, ordered services with the submitted prices, agreed terms, payment schedule, progress, messages from MAGICAL and attachments. |
| `/order/terms` | Order terms and privacy notice (editable in the admin panel). |
| Home page | New sections after "Services": selected projects and pricing (featured packages, popular services, offers marked "home page", order / custom offer / tracking buttons). Nav links «Պորտֆոլիո» and «Գնացուցակ» were added on desktop and in the mobile menu; footer links too. |

All new pages work in Armenian (default) and English with the same language button as the home page.

**Christmas Mode:** when it is active, portfolio and pricing cards get subtle gold/crimson accents, Christmas offers are
highlighted, snow/lights/music run on the portfolio and pricing pages, and the music keeps playing between pages.
The order form shows **no decoration** (only the music player keeps playing). When the mode is off, all of it disappears.

## 2. Imported content

### Portfolio (`MAGICAL_Portfolio.pdf`, 21 pages)
Images were extracted from the PDF and converted to WebP (`public/assets/portfolio/<slug>/NN.webp` + `-sm` thumbnails, 5.2 MB).

| Project | Category | Text from the PDF | Link | Images |
|---|---|---|---|---|
| Homely | Websites | Անշարժ գույքի հարթակ | homely.am | 4 |
| Strata Capital | Websites | Անշարժ գույքի ներկայացման կայք | stratacapital.am | 7 |
| France Formation | Websites | Կրթական կայք | france-formation.am | 7 |
| Tsiran | Websites | Կայքի ինտերֆեյս և բովանդակություն | tsiran.am | 5 |
| Semur | Websites | Ապրանքների ներկայացման կայք | semur.am | 5 |
| Kidemly | Websites | Մանկական խաղերի կայք | kidsgames.mom | 5 |
| MOA Gaming | Websites | Տեխնոլոգիական լուծումների ներկայացման կայք | moagaming.com | 6 |
| Autozone App | Mobile apps | Ավտոմոբիլային բջջային հավելվածի ինտերֆեյսներ | — | 5 (phone frames) |
| MAGICAL / Branding | Branding | Լոգոյի տարբերակներ և բրենդային գունային լուծումներ | — | 8 |
| MAGICAL / Visual design | Graphic design | Գովազդային և սոցիալական մեդիայի դիզայն | — | 8 |
| Christmas Market | E-commerce | from the client list; text paraphrased from christmas-market.am's own description | christmas-market.am | none yet |

Not invented: technologies, completion dates, detailed descriptions and project status are empty (the PDF does not contain
them) and are hidden on the site until an administrator fills them in. **Seven social-media posts from the PDF that show
photographs of well-known people were deliberately not imported** (image rights); they can be uploaded in the admin panel
if MAGICAL has the rights. magical.am itself (in the client list) is the company's own site and has no portfolio entry.

### Pricing (`Magical_Company_Commercial_Offer.pdf`)
All prices in AMD, exactly as in the document. Installment totals (e.g. 24 × 7,000 = 168,000 ֏) are computed, not typed.

| Item | One-time | 12 months (per month) | 24 months (per month) |
|---|---|---|---|
| Բիզնես կայք | 150,000 | 13,000 | 7,000 |
| Առցանց խանութ | 300,000 | 26,000 | 14,000 |
| Desktop ծրագիր | 280,000 | 24,000 | 13,000 |
| Բջջային հավելված | 320,000 | 28,000 | 15,000 |
| CRM համակարգ | 450,000 | 39,000 | 21,000 |
| Բոնուսային քարտեր | 180,000 | 16,000 | 9,000 |
| Ամրագրման համակարգ | 240,000 | 21,000 | 11,000 |
| Անհատական համակարգ | 600,000-ից | 52,000-ից | 28,000-ից |
| BUSINESS START (package) | — | 35,000 | 19,000 |
| BUSINESS PRO (package, «Առաջարկվող փաթեթ») | — | 72,000 | 39,000 |
| BUSINESS 360 (package) | — | 129,000 | 69,000 |

Monthly services: Կայքի սպասարկում 10,000; Առցանց խանութի սպասարկում 20,000; Ծրագրային սպասարկում 30,000-ից; Ամբողջական
սպասարկում 50,000-ից; SMM՝ 8 հրապարակում 50,000; SMM՝ 10 հրապարակում + 4 ռիլ 80,000; Պրեմիում մարքեթինգ 150,000-ից.
They are offered as additional services in the order form. Package features, "1 month of free technical support",
the advantages list, the conditions ("after the free period support is paid separately…"), the ownership note
("after the payments… ownership is transferred according to the contract") and the hero texts come from the document.
**No discounts were created.** Development timelines and hosting are not in the document and are empty.

Texts that I wrote (not from the documents) and that MAGICAL should review: the order terms and the privacy notice
(they describe what the system actually does), and the sentence that monthly payments are a payment schedule under a
service agreement and not a bank loan. All are editable in Admin → «Գնացուցակի կառավարում» → «Էջի տեքստեր և պայմաններ».

## 3. Admin panel (`/admin`)

| Tab | Who (role) | What you can do |
|---|---|---|
| Պատվերների կառավարում | owner, manager, sales | List with search (number, name, phone, email, business), filters (status, service, responsible person, dates, archive), sorting, CSV export (opens in Excel). Order card: customer and project details, attachments (download), status change with an optional message to the customer, internal notes, customer-visible messages, responsible employee, progress %, agreed price / individual discount / initial + monthly / months / offer text (every change is kept with before/after), payment schedule (generate from the agreed terms, mark payments received), tracking link for the customer, revoke links, archive, full history. The prices stored at submission never change. |
| Պորտֆոլիոյի կառավարում | owner, manager, editor | Create/edit projects, Armenian and English texts, SEO title/description, technologies, links, date, status, featured, home page, drag-and-drop order, publish / unpublish / archive / delete (delete only from the archive), preview of drafts (`?preview=1`, visible only to signed-in admins). Media: upload images (JPEG, PNG, WebP, AVIF up to 10 MB) and videos (MP4, WebM up to 80 MB), choose the frame (desktop / mobile / gallery), cover, alt texts, visibility, drag-and-drop order. Categories: create, translate, order, disable. |
| Գնացուցակի կառավարում | owner, manager, editor | Services and packages: category, type, price display («ֆիքսված», «-ից», «Պայմանագրային», hidden price, quotation only), features, free services, development time, maintenance terms, badges, featured / popular / home page / additional service / comparison flags, which add-ons the order form offers, comparison values, SEO, drag-and-drop order, publish / unpublish / archive / delete, card preview. Payment options per service: one-time, monthly installments (any months, optional initial payment), monthly subscription, development + monthly maintenance, custom quotation; default option; ownership/service note. Schedule future price changes; view price history. Also categories, comparison table rows, and page texts/conditions/terms. |
| Զեղչեր և հատուկ առաջարկներ | owner, manager, editor | Percentage or fixed discounts for the whole site, categories, or specific services/packages; optional limit to payment models; start/end date, live countdown (only with an end date), active switch, priority, usage limit, promo-code-only offers with codes (usage limit, expiry), Christmas discounts (only during Christmas Mode, or independent of it), "show on home page". The list shows status (active / scheduled / expired / disabled / waiting for Christmas Mode), uses and total customer savings. |
| Վիճակագրություն | owner, manager, sales | Orders by status, estimated order value, confirmed contract value, received payments (three separate figures), scheduled and overdue payments, discounts (promotions vs individual), most requested services and packages, add-ons, orders per month, page views (home, portfolio, project pages, pricing, order form), conversion. Everything is computed from database rows. |
| Թիմ | owner | Administrators and roles (owner, manager, editor, sales), new accounts, password reset, delete. The last owner cannot be removed. |

Existing tabs (messages, Pioneer Cards, Christmas Mode) are unchanged and visible to owner and manager.
Every administrator that existed before the update has the `owner` role.

## 4. Pricing and discount rules (server-side, `shared/sales.js`)

* Amounts are whole drams. The browser never sends prices: the server computes every quote and order.
* Totals: one-time = price; installments = initial + monthly × months; subscription = per month (× minimum term if set);
  development + maintenance = development fee plus a recurring monthly fee.
* **One discount per item, never stacked.** Among live promotions that cover the item (code-only ones only with their
  valid code) the highest `priority` wins; on a tie, the larger saving for the customer; then the older promotion.
* Percentage: every amount of the option is reduced. Fixed amount: one-time/development price minus the amount; for
  installments it comes off the initial payment first and the rest is spread over the months; for subscriptions it is per month.
* Discount percentage and savings are computed from the real before/after amounts. Expired promotions are switched off
  automatically (checked every 30 seconds and on every read) and are never shown; countdowns use the real end date.
* Christmas discounts with "only during Christmas Mode" follow the published Christmas Mode schedule.
* Orders store a full snapshot (amounts before/after discount, promotion, code). Later price changes don't affect them;
  agreed prices are stored separately with an audit trail.

## 5. API

Public (rate limited):
* `GET /api/portfolio`, `GET /api/portfolio/:slug` (add `?preview=1` as a signed-in admin to see drafts)
* `GET /api/pricing` (services with server-computed prices, categories, comparison features, live promotions, texts)
* `POST /api/pricing/quote` `{items:[{serviceId, optionId}], addons:[…], promoCode}`
* `POST /api/orders` (header `Idempotency-Key`, body: items, addons, customer, project, promoCode, acceptTerms, lang) → `{orderNo, token}`
* `POST /api/orders/attachments` (header `X-Order-Token`, raw file, within 3 hours, max 5 × 10 MB: PDF, JPG, PNG, WebP, DOCX, XLSX, PPTX, ZIP)
* `GET /api/orders/track` (header `X-Order-Token`), `POST /api/orders/lookup` `{orderNo, phone, email}`, `GET /api/orders/attachments/:id`
* `POST /api/track` `{page, key}` anonymous daily page-view counters
* `GET /sitemap.xml`, `GET /robots.txt`

Admin (session cookie + `X-CSRF-Token`, role checked on every route):
* Portfolio: `GET /api/admin/portfolio`, `GET|PUT /projects/:id`, `POST /projects`, `POST /projects/:id/status`, `DELETE /projects/:id`, `PUT /order`, `POST /projects/:id/media?role=`, `PATCH|DELETE /media/:id`, `PUT /projects/:id/media-order`, categories `POST|PUT|DELETE /categories(/:id)`, `PUT /categories-order` (all under `/api/admin/portfolio`)
* Pricing (under `/api/admin/pricing`): `GET /`, services `POST|PUT /services(/:id)`, `POST /services/:id/status`, `DELETE /services/:id`, `PUT /services-order`, options `POST /services/:id/options`, `PUT|DELETE /options/:id`, `PUT /services/:id/options-order`, schedules `POST /options/:id/schedules`, `DELETE /schedules/:id`, `GET /services/:id/history`, categories, features (`/features`, `/features-order`), `PUT /settings`, promotions `POST|PUT|DELETE /promotions(/:id)`, `POST /promotions/:id/active`, codes `POST /promotions/:id/codes`, `PATCH|DELETE /codes/:id`
* Orders (under `/api/admin/orders`): `GET /` (q, status, serviceId, assigneeId, from, to, archived, sort, page, pageSize), `GET /summary`, `GET /export.csv`, `GET /:id`, `POST /:id/status`, `POST /:id/notes`, `PUT /:id/agreement`, `PUT /:id/assign`, `PUT /:id/progress`, `PUT /:id/payments`, `POST /:id/archive`, `POST /:id/link`, `POST /:id/revoke-links`, `GET /attachments/:id`
* `GET /api/admin/analytics?from&to`, team `GET|POST /api/admin/team`, `PUT|DELETE /api/admin/team/:id`, `GET /api/admin/sales-audit`

Errors use the existing format `{ "error": { "code", "message", "fields"? } }`.

## 6. Database

* `008_sales_platform.sql`: new tables (portfolio_categories, portfolio_projects, portfolio_media, service_categories,
  services, payment_options, comparison_features, pricing_settings, price_schedules, price_history, promotions,
  promo_codes, orders, order_items, order_events, order_attachments, order_payments, page_views, sales_audit_log) and
  `admins.role` (default `owner`). Additive only.
* `009_sales_content_import.sql`: the imported content. Every insert is skipped if the row already exists, so it never
  overwrites admin edits.

## 7. Deployment

1. Back up the database and `data/uploads/` (as before).
2. Deploy the code, then `npm ci && npm run build` (creates `dist/portfolio.html`, `pricing.html`, `order.html` too).
3. `npm run migrate` (or start the server with auto-migration). Applies 008 and 009.
4. Optional `.env`: `SITE_URL` (default `https://magical.am`), `PORTFOLIO_UPLOAD_DIR`, `ORDER_UPLOAD_DIR`, `PORTFOLIO_MAX_IMAGE_MB`,
   `PORTFOLIO_MAX_VIDEO_MB`, `ORDER_WEBHOOK_URL`. Add `data/uploads/portfolio` and `data/uploads/orders` to backups.
   Order attachments are private: never serve that folder directly from nginx.
5. Restart the server. Check `/portfolio`, `/pricing`, `/order`, `/sitemap.xml`, and the admin tabs.
6. Submit the sitemap in Google Search Console if you use it.

## 8. Limitations

* **E-mail:** the project has no e-mail sending, so no confirmation e-mail is sent. The customer gets the order number and the
  tracking link on the confirmation page; the team sees new orders in the admin tab (badge). `ORDER_WEBHOOK_URL` can notify
  a chat/automation tool. Sending e-mail needs an SMTP/e-mail provider to be chosen.
* **Customer accounts:** the site has no customer login (Pioneer Card login is a separate membership system), so tracking uses signed links.
* **Payments:** no online payment integration exists, so none is requested; "received payments" are recorded by administrators.
* Uploaded images are not resized on the server; upload web-sized images (≤ 2000 px wide).
* Page views are anonymous daily counters (no cookies); bots are filtered by user agent only.
* Fields not present in the documents (technologies, dates, development timelines, hosting, detailed descriptions) must be filled in by an administrator if wanted.
