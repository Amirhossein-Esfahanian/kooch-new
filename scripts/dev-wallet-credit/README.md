# شارژ یک‌بارهٔ کیف پول آزمایشی — فقط Development

این ابزار مستقل فقط `WalletService.CreateCreditAsync` را فراخوانی می‌کند؛ سرویس API، hosted service، migration یا `SeedData` اجرا نمی‌شود. به startup یا پروژهٔ production اضافه نشده است و کامپایل Release آن عمداً رد می‌شود.

## پیش‌نیاز و واحد پول

- از ریشهٔ مخزن اصلی `E:\React\kooch`، در یک PowerShell **جدید** اجرا شود.
- شناسهٔ یک **User آزمایشی فعال** و هر دو مبلغ را صریحاً تعیین کنید. کاربر پیش‌فرض یا ایجاد خودکار کاربر وجود ندارد.
- مقصد بررسی‌شده در ۲۰۲۶/۱۲/۲۸: تنظیمات Development از `appsettings.json`، سرور `.`، ماشین SQL برابر `Copper-Desktop`، دیتابیس `KoochDb`، Windows Authentication. ابزار تنظیمات را دوباره از `KoochDbContextFactory` می‌خواند و مقصد صریح و محلی‌بودن ماشین را پیش از هر write بررسی می‌کند. connection string و رمز چاپ نمی‌شوند.
- کد این رویه `IRR` است؛ برچسب فعلی `pricing.currencyLabel` در دیتابیس **تومان** است. سرویس کیف پول هیچ تبدیل ریال/تومان انجام نمی‌دهد. مبلغ را دقیقاً با **مقیاس عددی مبلغ booking/session** وارد کنید؛ ضرب یا تقسیم در ۱۰ نکنید. `--unit-label` فقط برچسب نمایش را کنترل می‌کند، نه تبدیل واحد.
- ارقام انگلیسی، بدون جداکنندهٔ هزارگان و حداکثر دو رقم اعشار وارد کنید.
- یک `CashReceived` قابل برداشت و یک `PromotionalCredit` غیرقابل برداشت ساخته می‌شود. در این رویه هر دو `ExpiresAtUtc=null` دارند. اعتبار نقدی صرفاً شبیه‌سازی توسعه است، نه ثبت دریافت واقعی پول.
- `CreatedByUserId=null` یعنی عملیات داخلی توسعه؛ هویت احراز‌شده‌ای جعل نمی‌شود. هدف، SourceReference و توضیح توسعه در Lot ذخیره می‌شوند.

## دستور دقیق آماده‌سازی و preview

این بخش برنامه را کامپایل و فقط **preview خواندنی** را اجرا می‌کند. برنامهٔ API یا seed خودکار اجرا نمی‌شود و فایل خروجی backend در حال اجرا جایگزین نمی‌شود.

```powershell
Set-Location E:\React\kooch
$env:DOTNET_ENVIRONMENT = 'Development'
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$testUserId = [int](Read-Host 'شناسه User آزمایشی انتخاب‌شده')
$cashAmount = Read-Host 'مبلغ نقدی با مقیاس عددی session؛ ارقام انگلیسی'
$promoAmount = Read-Host 'مبلغ تشویقی با مقیاس عددی session؛ ارقام انگلیسی'
$creditArgs = @('--user-id', [string]$testUserId, '--cash', $cashAmount,
  '--promo', $promoAmount, '--currency', 'IRR', '--unit-label', 'تومان',
  '--server', '.', '--database', 'KoochDb')
$creditOutput = Join-Path $env:TEMP 'kooch-dev-wallet-credit'
dotnet build .\scripts\dev-wallet-credit\DevWalletCredit.csproj -c Debug "-p:BaseOutputPath=$creditOutput\" --verbosity minimal
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed; stop.' }
$creditTool = Join-Path $creditOutput 'Debug\net9.0\DevWalletCredit.dll'
dotnet $creditTool @creditArgs
if ($LASTEXITCODE -ne 0) { throw 'Preview failed; stop.' }
```

نام مقصد، User ID، مبالغ و نتیجهٔ `would create` یا `already present; skip` را بررسی کنید. فعال‌بودن User نشان نمی‌دهد که واقعاً حساب آزمایشی است؛ انتخاب درست با اجراکننده است. **بدون تأیید صریح ادامه ندهید.**

## دستور write — هنوز اجرا نشده

فقط پس از بررسی preview، در همان پنجره و با همان متغیرها:

```powershell
dotnet $creditTool @creditArgs --apply --confirm-user-id $testUserId --confirm-units raw-session-amounts
```

## Ledger و ایمنی تکرار

- هر اعتبار از تراکنش `Serializable` و قفل حساب/بازهٔ canonical موجود در `CreateCreditAsync` استفاده می‌کند و Lot و Credit entry را با هم ذخیره می‌کند. هیچ SQL برای دست‌کاری موجودی، insert مالی یا اصلاح ledger وجود ندارد.
- خود `CreateCreditAsync` idempotent نیست و `SourceReference` unique نیست. ابزار با الگوی موجود `sp_getapplock`، یک قفل **Session** مختص User/IRR/v1 روی همان اتصال باز می‌گیرد؛ این SQL صرفاً هماهنگ‌سازی اجرای این ابزار است، نه نوشتن دادهٔ مالی. قفل تا اتمام هر دو فراخوانی حفظ می‌شود و با قطع اتصال آزاد می‌شود. قفل تراکنشی حساب همچنان متعلق به سرویس است.
- شناسه‌ها ثابت‌اند: `dev-wallet-credit:v1:{userId}:IRR:cash` و `...:promo`. این prefix را تغییر ندهید و در ابزارهای دیگر استفاده نکنید.
- هر دو intent پیش از اولین write بررسی می‌شوند. Lot موجود باید به همان کاربر/ارز، نوع، وضعیت قابل برداشت، expiry و توضیح تعلق داشته باشد و اولین entry آن دقیقاً Credit با مبلغ اولیه باشد. تعداد تکراری، مبلغ متفاوت یا ledger ناسازگار، کل ادامهٔ اجرا را متوقف می‌کند.
- اجرای همان دستور، Lot موجود را **skip** می‌کند؛ حتی اگر بعداً خرج، hold، برداشت یا refund شده باشد. موجودی کم‌شده هرگز به معنای نیاز به شارژ دوباره نیست.
- بعد از هر ایجاد، Lot/entry دوباره خوانده و بررسی می‌شوند. موجودی قابل استفاده فقط با `GetBalanceAsync` نمایش داده می‌شود؛ ledger خالص با موجودی قابل استفاده یکی فرض نمی‌شود، چون hold، برداشت رزروشده و expiry مؤثرند. موجودی قبل/بعد دو snapshot جدا هستند و تغییر هم‌زمان عادی کیف پول ممکن است فاصلهٔ آن‌ها را تغییر دهد.
- دو اعتبار **یک تراکنش مشترک ندارند**؛ سرویس مالک تراکنش هر اعتبار است. اگر اجرا بعد از commit نقدی قطع شد، اجرای مجدد با **همان** ورودی، نقدی را skip و تشویقی را تکمیل می‌کند. برای جبران، Lot حذف نکنید، SourceReference عوض نکنید و مستقیم ledger را تغییر ندهید.
- تضمین تکرار برای همین رویه و اجراکنندگان همکاری‌کننده است؛ idempotency عمومی سرویس یا قید unique جدید ایجاد نشده است.

## وضعیت بررسی

- مقصد دیتابیس، نام واقعی ماشین، برچسب واحد و وجود سه جدول اصلی Wallet فقط با SELECT بررسی شده‌اند.
- کامپایل Debug ابزار و `--help` موفق شدند؛ guard محیط Production پیش از اتصال به دیتابیس رد شد. هشدار موجود مجوز ImageSharp در کامپایل Debug باقی است.
- قفل Session روی SQL Server با دو اتصال و یک resource تصادفیِ preflight بررسی شد: اتصال دوم هنگام نگه‌داشتن قفل رد شد و پس از آزادشدن آن موفق شد. هیچ credit یا داده‌ای در این بررسی نوشته نشد.
- هیچ User برای این کار انتخاب نشده و هیچ preview کاربر یا seed روی دیتابیس توسعه اجرا نشده است.
- اجرای واقعی و رقابت دو اجرای seed روی دیتابیس توسعه تا تأیید دستی انجام نمی‌شود. موفقیت کامپایل به معنی اجرای موفق seed یا تست concurrency نیست.
