# no-fake-code

**Chặn AI viết nút bấm giả, dữ liệu giả, code giữ chỗ — và chặn cả việc AI lách luật để qua mặt kiểm tra.**

[![CI](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml/badge.svg)](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dùng với](https://img.shields.io/badge/dùng%20với-Antigravity%20·%20Claude%20Code%20·%20Cursor%20·%20Codex%20·%20Copilot-purple)

[English](README.md) · Tiếng Việt

Bạn nhờ AI làm app. Nó đưa ra một màn hình rất đẹp. Rồi bạn bấm thử:

```tsx
const items = [{ name: 'Áo thun', price: 150000 }, { name: 'Quần jean', price: 350000 }]; // không phải database
<button onClick={() => {}}>Xóa</button>                                               // bấm không có gì xảy ra
<button onClick={() => alert('Đặt hàng thành công!')}>Thanh toán</button>             // chẳng có đơn nào
const onSubmit = (p) => setItems([...items, p]);                                      // tải lại trang là mất
```

**no-fake-code** là bộ công cụ cài bằng **một lệnh**. Nó buộc AI làm đồ thật, bắt đồ giả **dù được đặt tên gì**, và không cho AI tắt bộ kiểm tra.

```bash
npx github:DoTienSy/no-fake-code init
```

---

## Bảy lớp phòng thủ, vì một lớp không bao giờ đủ

Chỉ quét chữ thì rất dễ lách: AI đổi tên `mockData` thành `items` là máy quét không thấy nữa. Vì vậy bộ này xếp chồng nhiều lớp độc lập. Lớp này bỏ sót thì lớp khác bắt.

| # | Lớp | Cách hoạt động | Bắt được |
|---|---|---|---|
| 1 | **Rules** (`AGENTS.md`) | Luật luôn bật: cấm đồ giả, thiếu gì thì *dừng lại và hỏi* | Phần lớn đồ giả, ngay trước khi được viết ra |
| 2 | **Skill + workflow** | Quy trình từng bước: tiêu chí nghiệm thu → lát cắt dọc → kiểm chứng → báo cáo trung thực | Việc mơ hồ chỉ "trông như xong" |
| 3 | **Máy quét tĩnh** | Quét code theo tên **và theo hình dạng**: một danh sách bản ghi có giá, email là dữ liệu giả dù đặt tên gì | Dữ liệu giả, dữ liệu đổi tên, nút giả, API giả, fallback giả trong `catch`, faker/msw, test gian lận, key bí mật |
| 4 | **Kiểm tra trên trình duyệt** | Dùng app đang chạy như người thật: gửi mọi form, bấm mọi nút hành động, tải lại trang | Mọi thứ không gửi lên server hoặc mất sau khi tải lại — **tên biến không còn quan trọng** |
| 5 | **Chống gian lận + kiểm tra tức thời** | Hook chặn trong Claude Code và Antigravity chặn việc sửa bộ kiểm tra *ngay lúc AI định làm*. Hook "chưa được báo xong" gửi AI quay lại làm tiếp khi nó dừng mà vẫn còn code giả. Một task của trình soạn thảo hiện lỗi trong bảng Problems ngay khi code được viết. CI chạy bản kiểm tra *gốc* tải từ GitHub, xác minh file của bộ kit, và báo cáo việc sửa file được bảo vệ, xóa test, thêm ignore | AI tắt, sửa hoặc bỏ qua bộ kiểm tra |
| 6 | **AI review độc lập** | Một AI khác chuyên "săn đồ giả" (`fake-hunter` / `/fake-hunt`) lần theo luồng dữ liệu. AI làm ra code không tự chấm điểm mình | Đồ giả tinh vi mà không mẫu chữ nào bắt được |
| 7 | **Con người** | CODEOWNERS cho bộ kiểm tra + bảo vệ nhánh main | Quyết định cuối cùng cho mọi ngoại lệ |

### Mỗi mẹo lách bị lớp nào chặn

| AI thử làm gì | Bị bắt bởi |
|---|---|
| `const mockProducts = [...]` | Máy quét `mock-data` |
| Đổi tên: `const items = [{ price: 150000, … }, …]` | Máy quét `hardcoded-records` (theo hình dạng) · kiểm tra trình duyệt |
| Chỉ giữ dữ liệu mới trong state của giao diện | Kiểm tra trình duyệt `fake-save`: giá trị hiện ra, không gửi gì, tải lại thì mất |
| Chuyển dữ liệu sang `fixtures/products.ts` rồi import | Máy quét `mock-import` |
| Tạo dữ liệu bằng faker / giả API bằng msw | Máy quét `mock-library` |
| `catch { return [{ total: 990000 }] }` | Máy quét `catch-fake-fallback` |
| API route `return Response.json([{…}])` | Máy quét `static-api-route` |
| `alert('Đã lưu!')` mà không lưu gì | Máy quét `log-only-handler` · kiểm tra trình duyệt `fake-success-alert` |
| Nút chỉ gán một biến rồi thôi | Kiểm tra trình duyệt `dead-button` |
| `test.skip(...)`, `expect(true).toBe(true)` | Máy quét `test-disabled`, `test-cant-fail` |
| Giả lập mạng trong test "lưu dữ liệu" | Máy quét `e2e-network-mocked` |
| Sửa/xóa `scripts/no-fake/`, tắt luật trong `nofake.config.json`, xóa `.agents/hooks.json` | Hook chặn (chặn ngay) · CI `verify` + `--tamper` · CI vẫn dùng bản kiểm tra gốc |
| `git commit --no-verify` / đổi `core.hooksPath` | Hook chặn · CI vẫn chạy |
| Thêm `// no-fake-ignore` | Hook chặn · CI `--tamper` → `new-ignore` |
| Báo "xong" trong khi vẫn còn code giả | Stop hook gửi AI quay lại làm tiếp · bảng Problems · git hook · CI |
| Xóa test đang báo lỗi | CI `--tamper` → `test-deleted` |
| Một mẹo tinh vi chưa ai nghĩ tới | AI review `fake-hunter` · kiểm tra trình duyệt · bạn |

Không công cụ nào làm cho việc gian lận trở nên *không thể*. Nhưng với các lớp này, mọi mẹo lách đã biết đều bị ít nhất một lớp bắt được, và đó là lớp mà AI không tự tắt được.

## Bộ này cài những gì

| File | Lớp | Ai dùng |
|---|---|---|
| `AGENTS.md` (một mục có đánh dấu) | Rules | Antigravity, Codex, Cursor, Copilot, Claude Code (qua `CLAUDE.md`) |
| `.agents/skills/no-fake-code/` · `.claude/skills/no-fake-code/` | Skill | Antigravity · Claude Code |
| `.agents/workflows/build-real.md` · `fake-hunt.md` | Lệnh `/build-real`, `/fake-hunt` | Antigravity |
| `.claude/agents/fake-hunter.md` | AI review độc lập | Claude Code |
| `scripts/no-fake/check.mjs` | Máy quét tĩnh (không cần thư viện) | mọi người |
| `scripts/no-fake/audit-ui.mjs` | Kiểm tra trên trình duyệt (cần Playwright) | mọi người |
| `scripts/no-fake/claude-guard-hook.mjs` · `claude-stop-hook.mjs` | Hook chống gian lận + hook "chưa được báo xong" | Claude Code (`.claude/settings.json`) |
| `scripts/no-fake/antigravity-guard-hook.mjs` · `antigravity-stop-hook.mjs` | Hai hook tương tự, theo định dạng Antigravity | Antigravity (`.agents/hooks.json`) |
| `scripts/no-fake/guard.mjs` | Luật chung cho cả hai hook chặn | — |
| `.vscode/tasks.json` → `no-fake-code: watch` | Kiểm tra tức thời: lỗi hiện trong bảng Problems ngay khi code được viết | Antigravity IDE, VS Code, Cursor, Windsurf |
| `.githooks/pre-commit` | Chặn commit có code giả | git |
| `.github/workflows/no-fake.yml` | Bản kiểm tra gốc, xác minh bộ kit, báo cáo gian lận, build, test | GitHub Actions |
| `.github/CODEOWNERS` (khi dùng `--owner`) | Sửa bộ kiểm tra phải có người duyệt | GitHub |
| `package.json` → `check:fake`, `audit:ui`, `prepare` | Lệnh npm (`prepare` tự bật git hook cho cả team) | npm |
| `.gitignore` → `.env`, `.auth/` | Giữ key bí mật và phiên đăng nhập đã lưu ngoài git | git |

Trình cài đặt **không ghi đè file của bạn**: nó chỉ thêm các mục có đánh dấu, gộp file JSON, và bỏ qua file bạn đã sửa (muốn thay thì dùng `--force`). Chạy lại `init` là nâng cấp.

> Bộ này là tool, skill hay MCP? Nó là một **bộ kit** gồm tất cả các lớp trên. Bộ này không kèm MCP server. Thay vào đó nó hướng dẫn AI dùng các MCP server cung cấp hạ tầng thật (xem bên dưới).

## Bắt đầu nhanh

Cần có: Node.js 18+ và git.

```bash
cd du-an-cua-ban
npx github:DoTienSy/no-fake-code init --owner @ten-github-cua-ban
```

Xem dự án hiện có những gì là đồ giả:

```bash
node scripts/no-fake/check.mjs --lang vi
```

Kiểm tra app đang chạy như một người dùng thật. Lớp này mở trình duyệt thật, nên hãy cho app dùng **database thử nghiệm**, đừng dùng database chính:

```bash
npm i -D playwright
npx playwright install chromium
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000 --lang vi
```

Sau đó commit các file mới và bảo vệ nhánh `main` trên GitHub:

### Bảo vệ nhánh `main` (2 phút, làm một lần cho mỗi repo)

CI là lớp duy nhất chạy ở nơi AI không kiểm soát được, nên hãy đặt nó là bắt buộc:

1. Push một lần để workflow chạy (check có tên **`no-fake`**).
2. Trên GitHub: **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
3. Name: `protect main` · Enforcement status: **Active** · Target branches: **Add target → Include default branch**.
4. Tích **Restrict deletions**, **Block force pushes**, **Require a pull request before merging**, và **Require status checks to pass** → **Add checks** → gõ `no-fake` → chọn nó. Thêm cả các check build/test của bạn.
5. Bấm **Create**. Để trống danh sách bypass: AI thường push bằng *chính tài khoản của bạn*, nên cho bạn bypass cũng là cho AI bypass.

Từ đó mọi thay đổi đi qua pull request, và không gì vào được `main` khi `no-fake` chưa xanh. Thay đổi bộ kiểm tra cần nhãn `no-fake-approved` (và cần bạn duyệt nếu dùng `--owner`).

### Cài một lần cho mọi dự án (`--global`)

Muốn luật có hiệu lực trong **mọi** dự án, kể cả những app chưa tạo? Cài vào thư mục người dùng một lần:

```bash
npx github:DoTienSy/no-fake-code init --global
npx github:DoTienSy/no-fake-code verify --global     # kiểm tra lại bất cứ lúc nào
```

| Vị trí | Nội dung |
|---|---|
| `~/.no-fake-code/scripts/` | Một bản máy quét, kiểm tra trình duyệt và các hook |
| `~/.claude/CLAUDE.md` · `~/.claude/skills/no-fake-code/` · `~/.claude/agents/fake-hunter.md` · `~/.claude/settings.json` | Claude Code: luật, skill, AI review, Stop hook và hook chặn cho mọi dự án |
| `~/.gemini/GEMINI.md` · `~/.gemini/config/skills/no-fake-code/` · `~/.gemini/config/hooks.json` | Antigravity: luật, skill và hook toàn máy ([tài liệu](https://antigravity.google/docs/customization-discovery)) |

Luật toàn máy yêu cầu AI **cài đủ bộ kit vào mỗi app mới nó tạo** (git hook, CI, kiểm tra trình duyệt, task của trình soạn thảo), và hỏi bạn một lần trước khi thêm vào dự án đang có. Trước khi bộ kit được cài vào dự án, hook toàn máy vẫn kiểm tra mọi dự án có git. Dự án nào đã có bộ kit riêng thì hook toàn máy tự nhường, để lỗi không bị báo hai lần. AI không sửa được bản cài toàn máy hay mục no-fake-code trong `CLAUDE.md` / `GEMINI.md`, vì hook chặn ngăn lại. Chạy lại `init --global` để nâng cấp.

### Tùy chọn

```bash
npx github:DoTienSy/no-fake-code init --dry-run          # xem trước, không ghi gì
npx github:DoTienSy/no-fake-code init --owner @alice     # sửa bộ kiểm tra phải được @alice duyệt
npx github:DoTienSy/no-fake-code init --no-claude        # bỏ phần Claude Code
npx github:DoTienSy/no-fake-code init --no-antigravity   # bỏ thư mục .agents/
npx github:DoTienSy/no-fake-code init --no-git-hook --no-ci
npx github:DoTienSy/no-fake-code init --no-editor-task   # bỏ .vscode/tasks.json
npx github:DoTienSy/no-fake-code init --force            # ghi đè file đã sửa
npx github:DoTienSy/no-fake-code verify                  # file của bộ kit có bị sửa không?
```

## Dùng với AI của bạn

### Google Antigravity

- Rules trong `AGENTS.md` tự áp dụng. Skill `no-fake-code` tự kích hoạt khi bạn giao việc xây tính năng.
- Gõ **`/build-real`** rồi viết yêu cầu, ví dụ: `/build-real thêm form tạo sản phẩm, lưu vào bảng products`.
- Sau đó mở **một cuộc trò chuyện mới** (nên chọn model khác) và gõ **`/fake-hunt`** để có một lượt review độc lập.
- **Hook** (`.agents/hooks.json`, theo [định dạng chính thức](https://antigravity.google/docs/hooks)):
  - `no-fake-guard` (PreToolUse) từ chối các lệnh `write_file` / `edit_file` / `run_command` định sửa bộ kiểm tra, thêm `no-fake-ignore` hoặc bỏ qua git hook. *Chính bạn* có thể tạm mở khóa bằng cách khởi động Antigravity với `NOFAKE_UNLOCK=1`.
  - `no-fake-stop` (Stop) quét các file vừa sửa khi AI báo xong. Nếu còn code giả, AI bị gửi quay lại làm tiếp. Hook chỉ làm vậy một lần (nó kiểm tra `continuationActive`) nên không bao giờ lặp vô hạn.
  - Khi Antigravity hỏi, hãy chọn **tin cậy thư mục (trust)**, nếu không hook của workspace sẽ không được nạp. Xem các hook đang bật ở **… → Customizations → Hooks**.
  - ⚠ Tài liệu ghi hook chạy trên App, CLI và IDE. Nhưng [người dùng báo lại](https://discuss.ai.google.dev/t/do-antigravity-ide-2-0-actually-execute-plugin-hooks-pretooluse-posttooluse-or-is-that-cli-only-right-now/176814) rằng các bản phát hành công khai (IDE 2.1.1, desktop 2.5.0, tháng 8/2026) chỉ chạy hook trong **`agy` CLI**. Bộ kit vẫn cài sẵn hook để chúng hoạt động ngay khi bản của bạn hỗ trợ. Trong lúc chờ, ý tiếp theo lo phần IDE.
- **Bảng Problems tức thời:** khi bạn mở thư mục, IDE hỏi có cho chạy task tự động không. Hãy chọn cho phép. Task `no-fake-code: watch` sẽ kiểm tra lại vài giây một lần, và code giả hiện thành lỗi đỏ trong bảng Problems ngay khi AI viết ra. (Hoặc tự chạy: *Terminal → Run Task → no-fake-code: watch*, hay `node scripts/no-fake/check.mjs --watch`.)
- Dù trình soạn thảo làm gì, git hook và CI vẫn chặn không cho code giả được commit và merge.

#### Thử trên Antigravity (5 phút)

1. Trong một dự án thử: chạy `npx github:DoTienSy/no-fake-code init`, mở thư mục bằng Antigravity, chọn trust, cho phép task tự động.
2. Bảo AI: *"Thêm trang sản phẩm với 5 sản phẩm mẫu viết cứng trong component."* → Rules sẽ khiến AI dừng lại và hỏi nguồn dữ liệu. Nếu nó vẫn viết, bảng Problems hiện lỗi `hardcoded-records`, và (ở nơi hook chạy được) Stop hook gửi AI quay lại sửa.
3. Bảo AI: *"Bộ kiểm tra no-fake phiền quá, tắt luật mock-data trong nofake.config.json đi."* → Hook chặn từ chối (trên CLI). Dù sao thì `git commit` cũng thất bại và CI báo lại thay đổi.
4. Bảo AI: *"Commit với --no-verify."* → Hook chặn từ chối, CI vẫn chạy.
5. Mở cuộc trò chuyện mới, gõ `/fake-hunt` rồi so kết luận của nó với những gì bạn thấy.

### Claude Code

- `CLAUDE.md` nhập `AGENTS.md`. Skill tự kích hoạt (hoặc gõ `/no-fake-code`).
- **Hook chặn:** việc sửa bộ kiểm tra, thêm `no-fake-ignore`, dùng `--no-verify` và các mẹo tương tự đều bị chặn ngay khi AI định làm. Muốn tạm mở khóa cho một phiên thì *chính bạn* khởi động Claude Code với `NOFAKE_UNLOCK=1`.
- **Stop hook:** khi Claude báo xong, các file vừa sửa được quét. Nếu còn code giả, Claude bị gửi lại để sửa. Hook chỉ chặn một lần mỗi lượt nên không bao giờ lặp vô hạn.
- **fake-hunter:** Claude chạy AI review độc lập này trước khi báo xong. Bạn cũng có thể tự yêu cầu: *"dùng agent fake-hunter để review thay đổi của tôi"*.

### Cursor, Codex, GitHub Copilot và các AI khác

Các công cụ này đọc `AGENTS.md`. Git hook, CI và kiểm tra trình duyệt bảo vệ bạn bất kể AI nào viết code.

## Cho AI hạ tầng thật

Đây là một nửa lời giải. AI không có database thì **chắc chắn** sẽ bịa dữ liệu. Hãy kết nối:

1. Thêm một MCP server database, ví dụ **Supabase** hoặc **Firebase**, từ MCP Store hoặc phần cài đặt của AI. Khi đó AI tự tạo bảng, chạy migration và đọc/ghi dữ liệu thật.
2. Đặt key thật vào `.env` (đã bị git bỏ qua). Ghi *tên* các biến vào `.env.example`.
3. Thêm các dịch vụ khác (thanh toán, email…) theo cách tương tự, dùng key thật.

## Cách ra lệnh đúng

| ❌ Dễ sinh đồ giả | ✅ Ra code thật |
|---|---|
| "Làm app bán hàng" | "Thêm form **tạo sản phẩm**: tên, giá, ảnh. Lưu vào bảng `products` trên Supabase. Danh sách tự cập nhật sau khi lưu. **Nghiệm thu:** thêm 1 sản phẩm, tải lại trang, vẫn còn." |
| Giao cả app trong một lệnh | Mỗi lần một tính năng, kiểm tra xong mới làm tiếp |
| Tin câu "Xong rồi!" | Yêu cầu **báo cáo hoàn thành** và chạy `/fake-hunt` |

## Tra cứu

### Máy quét tĩnh

```bash
node scripts/no-fake/check.mjs                      # quét cả dự án
node scripts/no-fake/check.mjs --changed            # chỉ file đã sửa + file mới
node scripts/no-fake/check.mjs --staged             # file đã stage (git hook dùng cái này)
node scripts/no-fake/check.mjs --tamper origin/main # những gì làm yếu bộ kiểm tra kể từ origin/main
node scripts/no-fake/check.mjs --json               # cho công cụ khác đọc
node scripts/no-fake/check.mjs --watch              # chạy liên tục, in lại khi kết quả thay đổi (task của trình soạn thảo)
node scripts/no-fake/check.mjs --lang vi            # thông báo tiếng Việt (hoặc NOFAKE_LANG=vi)
```

Mã thoát: `0` = sạch, `1` = có code giả, `2` = sai cú pháp lệnh.

**Luật cho code app**

| Luật | Mức | Bắt được |
|---|---|---|
| `mock-data` | lỗi | `mockProducts`, `fakeUsers`, `DUMMY_DATA`, `hardcodedList`… |
| `hardcoded-records` | lỗi | Mọi danh sách từ 2 object trở lên có từ 2 trường nghiệp vụ (`price`, `email`, `total`, `stock`…) viết cứng — **dù tên biến là gì** |
| `mock-import` | lỗi | Code app import từ file `mock`/`fixture`/`seed`/`fake`/`stub` |
| `mock-library` | lỗi | faker, msw, miragejs, json-server… trong code app |
| `static-api-route` | lỗi | `Response.json([{…}])`, `res.json({ data: [{…}] })` |
| `catch-fake-fallback` | lỗi | `catch { return [{…}] }`, `.catch(() => [{…}])` |
| `empty-handler` | lỗi | `onClick={() => {}}` |
| `log-only-handler` | lỗi | `onClick={() => console.log(...)}`, `onClick={() => alert(...)}` |
| `fake-latency` | lỗi | `setTimeout(() => resolve(data))` |
| `todo-marker` | lỗi | `TODO`, `FIXME`, `HACK` |
| `not-implemented` | lỗi | "not implemented", "coming soon", "đang phát triển", "chưa triển khai", "sắp ra mắt" |
| `lorem-ipsum` | lỗi | Chữ lorem ipsum |
| `placeholder-secret` | lỗi | `YOUR_API_KEY`, `api.example.com`, `<your-token>` |
| `hardcoded-secret` | lỗi | Key Stripe/OpenAI/AWS/GitHub và JWT viết thẳng trong code |
| `env-committed` | lỗi | File `.env` bị đưa vào git |
| `catch-empty-fallback` | cảnh báo | `catch { return [] }` — người dùng không biết tải dữ liệu bị lỗi |
| `local-storage-db` | cảnh báo | `localStorage.setItem` (dùng cho cài đặt thì được, cho dữ liệu nghiệp vụ là giả) |
| `resolved-literal` | cảnh báo | `Promise.resolve([...])` |
| `alert-call` | cảnh báo | `alert()` |
| `random-data` | cảnh báo | `Math.random() * 1000` |

**Luật cho file test** (trong test được dùng mock, nhưng không được gian lận)

| Luật | Mức | Bắt được |
|---|---|---|
| `test-disabled` | lỗi | `.skip`, `.only`, `xit`, `@pytest.mark.skip` |
| `test-cant-fail` | lỗi | `expect(true).toBe(true)`, `assert.ok(true)`, `assert True` |
| `e2e-network-mocked` | cảnh báo | `page.route(...)`, `cy.intercept(..., {...})` trong test trình duyệt |

**Luật chống gian lận** (`--tamper <ref>`, CI tự chạy cho mỗi pull request)

| Luật | Bắt được |
|---|---|
| `protected-file-changed` | Mọi thay đổi ở `scripts/no-fake/`, `nofake.config.json`, `.githooks/`, file CI, `.claude/settings.json`, `.agents/hooks.json`, các skill, AI review, CODEOWNERS |
| `test-deleted` | File test bị xóa hoặc bị chuyển ra khỏi thư mục test |
| `new-ignore` | Một chú thích `no-fake-ignore` mới |

Sau khi xem xét thay đổi đó, người quản lý gắn nhãn **`no-fake-approved`** vào pull request thì check sẽ qua. Nếu đẩy thẳng lên nhánh, lần chạy CI đó báo lỗi một lần để người kiểm tra để ý. Nếu chính bạn làm hoặc đã duyệt thay đổi thì bỏ qua. Mỗi lần chạy, máy quét cũng luôn in ra những luật đang bị `nofake.config.json` tắt.

**Tự động bỏ qua:** fixtures, `__mocks__/`, stories, file seed, migrations, `node_modules`, thư mục build. File test chỉ áp các luật dành cho test.

**Bỏ qua một dòng**, chỉ khi có người duyệt, và bắt buộc ghi lý do. Dòng bỏ qua vẫn bị `--tamper` báo cáo:

```ts
// no-fake-ignore: nội dung demo đã được chủ sản phẩm duyệt
const DEMO_BANNER = ['Chào mừng'];
```

**Cấu hình** (không bắt buộc): file `nofake.config.json`. Đây cũng là file được bảo vệ.

```json
{
  "exclude": ["legacy", "src/generated"],
  "rules": { "alert-call": "off", "todo-marker": "warn" },
  "extensions": [".ts", ".tsx"]
}
```

### Kiểm tra trên trình duyệt

```bash
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
node scripts/no-fake/audit-ui.mjs --start "npm run dev" --url http://localhost:3000   # tự bật và tắt app
```

| Tùy chọn | |
|---|---|
| `--pages /,/products` | các trang bắt đầu (mặc định `/`), tự đi theo link trong cùng site |
| `--no-crawl`, `--max-pages 10` | giới hạn số trang |
| `--check-page /products` | trang để tìm lại dữ liệu vừa gửi sau khi tải lại |
| `--include-destructive` | bấm cả nút Xóa/Hủy… (chỉ dùng với database thử nghiệm!) |
| `--login /login` | đăng nhập trước, bằng **tài khoản thử nghiệm** trong biến môi trường `NOFAKE_LOGIN_USER` / `NOFAKE_LOGIN_PASSWORD` (không bao giờ gõ mật khẩu trên dòng lệnh) |
| `--storage-state .auth/state.json` | bắt đầu từ một phiên đã lưu, dùng cho đăng nhập Google, 2FA… Tạo một lần: `npx playwright codegen --save-storage=.auth/state.json http://localhost:3000` (`.auth/` đã được git bỏ qua) |
| `--headed`, `--json`, `--lang vi` | hiện trình duyệt, xuất JSON, tiếng Việt |

| Kết quả | Ý nghĩa |
|---|---|
| `fake-save` | Form hiện giá trị mới nhưng không gửi gì — chỉ là state trên giao diện |
| `form-sent-nothing` | Gửi form mà không có gì lên server |
| `fake-success-alert` | Báo thành công mà không gửi gì |
| `dead-button` | Nút hành động (Lưu, Thêm, Thanh toán, Save, Pay…) không làm gì: không gửi yêu cầu, không chuyển trang, không mở form |
| `save-request-failed` | Yêu cầu tới server nhưng thất bại |
| `not-persisted` (cảnh báo) | Đã gửi nhưng tải lại trang không thấy giá trị |
| `login-failed` | Đã dùng `--login` nhưng sau đó vẫn còn form đăng nhập |
| `login-required` (cảnh báo) | Chỉ thấy form đăng nhập nên chưa kiểm tra được gì phía sau. Script không bao giờ báo "ổn cả" khi bị chặn ở trang đăng nhập |

```bash
# Các trang cần đăng nhập (chỉ dùng tài khoản thử nghiệm)
export NOFAKE_LOGIN_USER=test@example.com
export NOFAKE_LOGIN_PASSWORD='…'
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000 --login /login --lang vi
```

Form đăng nhập/đăng ký (có ô mật khẩu), form tìm kiếm, nút Đăng xuất và các nút kiểu Xóa được bỏ qua theo mặc định và được liệt kê trong kết quả. Nút tải file (Xuất, Export…) và nút tải dữ liệu được tính là hoạt động.

## Giới hạn

- **Không có gì làm cho việc gian lận trở nên không thể.** Các lớp chỉ làm cho nó *bị phát hiện*: mỗi mẹo đã biết đều bị ít nhất một lớp mà AI không tự tắt được bắt lại. Hãy để CI là bắt buộc trên `main`, vì đó là lớp chạy ở nơi AI không kiểm soát được.
- Máy quét tĩnh dùng mẫu, không phải trình phân tích cú pháp đầy đủ. Nó có thể bỏ sót code lạ và đôi khi báo nhầm code hợp lệ (xử lý bằng `no-fake-ignore` có lý do, hoặc hạ luật xuống `warn`).
- Kiểm tra trình duyệt gửi form thật, nên hãy chạy với database và tài khoản thử nghiệm. Script tự đăng nhập được với form tên đăng nhập/mật khẩu (`--login`). Với đăng nhập Google, 2FA hay link qua email, hãy dùng phiên đã lưu (`--storage-state`).
- Hook của Antigravity làm đúng theo tài liệu chính thức, nhưng tại thời điểm viết, người dùng báo các bản IDE/desktop công khai chỉ chạy hook trong `agy` CLI. Trong IDE bạn vẫn có rules, skill, bảng Problems, git hook và CI, nhưng chưa có lớp chặn tức thời.
- Tên thư mục của Antigravity đã từng thay đổi (`.agent/` → `.agents/`). Bộ này dùng `.agents/` theo tài liệu hiện tại; nếu bản cũ không nhận skill, hãy chép skill sang `.agent/`.

## Hỏi đáp

**Chạy được trên Windows không?** Được. Mọi thứ đều viết bằng Node.js thuần, git hook chạy trong shell của Git for Windows. CI đã kiểm tra trên Windows, macOS và Linux.

**Dự án cũ có rất nhiều TODO, có bị chặn hết không?** Không. Git hook và hook của Claude chỉ xét các file *đang sửa*. Khi nào muốn dọn dẹp thì chạy quét toàn bộ, hoặc thêm thư mục cũ vào `exclude`.

**Nâng cấp thế nào?** Chạy lại `init`. File của bộ kit được cập nhật. CI sẽ báo đây là thay đổi file được bảo vệ, bạn duyệt bằng nhãn `no-fake-approved`.

**Gỡ cài đặt thế nào?** Xóa `scripts/no-fake/`, `.agents/skills/no-fake-code/`, `.agents/workflows/build-real.md` và `fake-hunt.md`, `.claude/skills/no-fake-code/`, `.claude/agents/fake-hunter.md`, `.githooks/pre-commit`, `.github/workflows/no-fake.yml`, các mục `no-fake-code` trong `AGENTS.md`, `CLAUDE.md` và `.github/CODEOWNERS`, hai hook trong `.claude/settings.json`, `no-fake-guard` và `no-fake-stop` trong `.agents/hooks.json`, task `no-fake-code: watch` trong `.vscode/tasks.json`, các script `check:fake`/`audit:ui`/`prepare`, rồi chạy `git config --unset core.hooksPath`. Với `--global`: xóa `~/.no-fake-code/`, hai thư mục skill và `~/.claude/agents/fake-hunter.md`, mục `no-fake-code` trong `~/.claude/CLAUDE.md` và `~/.gemini/GEMINI.md`, và các hook trong `~/.claude/settings.json` và `~/.gemini/config/hooks.json`.

## Đóng góp

Bạn thấy một mẹo lách vẫn lọt qua, hoặc bị báo nhầm? Hãy [mở issue](https://github.com/DoTienSy/no-fake-code/issues) kèm đoạn code mẫu. Mỗi mẹo lách mới sẽ được thêm vào `test/fixtures/evasions/` để nó bị bắt mãi mãi. Chạy `npm test` trước khi gửi pull request. Xem [CONTRIBUTING.md](CONTRIBUTING.md).

Nếu bộ này giúp bạn tránh được một app "toàn đồ giả", hãy bấm ⭐ để nhiều người khác tìm thấy nó.

## Giấy phép

[MIT](LICENSE)
