# no-fake-code

**Chặn AI viết nút bấm giả, dữ liệu giả và code giữ chỗ.**

[![CI](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml/badge.svg)](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dùng với](https://img.shields.io/badge/dùng%20với-Antigravity%20·%20Claude%20Code%20·%20Cursor%20·%20Codex%20·%20Copilot-purple)

[English](README.md) · Tiếng Việt

Bạn nhờ AI làm app. Nó đưa ra một màn hình rất đẹp. Rồi bạn bấm thử:

```tsx
const mockProducts = [{ id: 1, name: 'Lorem ipsum', price: 100 }];   // không phải database của bạn
<button onClick={() => {}}>Xóa</button>                               // bấm không có gì xảy ra
<button onClick={() => alert('Đặt hàng thành công!')}>Thanh toán</button>  // chẳng có đơn nào
// TODO: kết nối API thật                                              // không bao giờ làm
```

**no-fake-code** là bộ công cụ cài bằng **một lệnh**. Nó buộc AI làm đồ thật, và **chặn lại** khi AI vẫn cố làm đồ giả.

```bash
npx github:DoTienSy/no-fake-code init
```

---

## Vì sao AI làm đồ giả, và bộ này sửa thế nào

| Nguyên nhân | Bộ này làm gì |
|---|---|
| AI không có backend/key thật nên tự bịa dữ liệu | Rules bắt AI **dừng lại và hỏi** thay vì làm giả |
| Yêu cầu mơ hồ nên AI chỉ lo cho *trông đẹp* | Skill/workflow bắt viết tiêu chí nghiệm thu và làm **lát cắt dọc** (dữ liệu → API → giao diện → test) |
| Không ai kiểm tra nên "xong" chỉ là lời nói | Script kiểm tra + git hook + CI + hook của Claude Code **tự động chặn** |

Chỉ dặn dò thì không đủ, vì AI đôi khi phớt lờ lời dặn. Vì vậy bộ này kết hợp **hướng dẫn** (rules, skill, workflow) với **cưỡng chế** (script làm commit thất bại, làm CI thất bại, hoặc không cho AI báo "xong").

## Bộ này cài những gì

| File | Là gì | Ai dùng |
|---|---|---|
| `AGENTS.md` (một mục có đánh dấu) | **Rules** — luật luôn bật | Antigravity, Codex, Cursor, Copilot, Claude Code (qua `CLAUDE.md`) |
| `.agents/skills/no-fake-code/` | **Skill** — quy trình từng bước, tự nạp khi cần | Antigravity |
| `.claude/skills/no-fake-code/` | Cùng **skill** đó | Claude Code |
| `.agents/workflows/build-real.md` | **Workflow** — lệnh `/build-real` | Antigravity |
| `scripts/no-fake/check.mjs` | **Script kiểm tra** — không cần thư viện, tìm code giả | mọi người |
| `.githooks/pre-commit` | **Git hook** — chặn commit có code giả | git |
| `.github/workflows/no-fake.yml` | **CI** — chạy kiểm tra, build, test mỗi lần push | GitHub |
| `.claude/settings.json` (Stop hook) | **Hook của agent** — Claude Code không thể báo xong khi còn code giả | Claude Code |
| `package.json` → `check:fake`, `prepare` | Lệnh npm (`prepare` tự bật git hook cho cả team) | npm |
| `.gitignore` → `.env` | Giữ key bí mật ngoài git | git |

Trình cài đặt **không ghi đè file của bạn**: nó chỉ thêm một mục có đánh dấu vào `AGENTS.md`/`CLAUDE.md`, gộp file JSON, và bỏ qua những file bạn đã sửa (muốn thay thì dùng `--force`). Chạy lại lệnh `init` là nâng cấp.

> Bộ này là tool, skill hay MCP? Nó là một **bộ kit** gồm đủ các lớp cần thiết: rules + skill + workflow + script kiểm tra. Bộ này không kèm MCP server. Thay vào đó nó **hướng dẫn AI dùng** các MCP server cung cấp hạ tầng thật (xem bên dưới).

## Bắt đầu nhanh

Cần có: Node.js 18+ và git.

```bash
cd du-an-cua-ban
npx github:DoTienSy/no-fake-code init
```

Xem dự án hiện có những gì là đồ giả:

```bash
node scripts/no-fake/check.mjs --lang vi
```

Sau đó commit các file mới để cả team và CI cùng dùng.

### Tùy chọn

```bash
npx github:DoTienSy/no-fake-code init --dry-run          # xem trước, không ghi gì
npx github:DoTienSy/no-fake-code init --no-claude        # bỏ phần Claude Code
npx github:DoTienSy/no-fake-code init --no-antigravity   # bỏ thư mục .agents/
npx github:DoTienSy/no-fake-code init --no-git-hook --no-ci
npx github:DoTienSy/no-fake-code init --force            # ghi đè file đã sửa
```

## Dùng với AI của bạn

### Google Antigravity

- Rules trong `AGENTS.md` tự áp dụng.
- Gõ **`/build-real`** rồi viết yêu cầu, ví dụ: `/build-real thêm form tạo sản phẩm, lưu vào bảng products`.
- Skill `no-fake-code` tự kích hoạt khi bạn giao việc xây tính năng.

### Claude Code

- `CLAUDE.md` nhập `AGENTS.md` nên rules luôn áp dụng.
- Skill tự kích hoạt, hoặc gõ `/no-fake-code`.
- Khi Claude báo xong, **Stop hook** quét các file vừa sửa. Nếu thấy code giả, Claude bị gửi lại để sửa. Hook chỉ chặn một lần mỗi lượt nên không bao giờ lặp vô hạn.

### Cursor, Codex, GitHub Copilot và các AI khác

Các công cụ này đọc `AGENTS.md`. Git hook và CI bảo vệ bạn bất kể AI nào viết code.

## Cho AI hạ tầng thật

Đây là một nửa lời giải. AI không có database thì **chắc chắn** sẽ bịa dữ liệu. Hãy kết nối:

1. Thêm một MCP server database, ví dụ **Supabase** hoặc **Firebase**, từ MCP Store hoặc phần cài đặt của AI. Khi đó AI tự tạo bảng, chạy migration và đọc/ghi dữ liệu thật.
2. Đặt key thật vào `.env` (đã bị git bỏ qua). Ghi *tên* các biến vào `.env.example`.
3. Cần thêm dịch vụ nào (thanh toán, email…) thì thêm MCP server hoặc SDK của dịch vụ đó, dùng key thật.

## Cách ra lệnh đúng

| ❌ Dễ sinh đồ giả | ✅ Ra code thật |
|---|---|
| "Làm app bán hàng" | "Thêm form **tạo sản phẩm**: tên, giá, ảnh. Lưu vào bảng `products` trên Supabase. Danh sách tự cập nhật sau khi lưu. **Nghiệm thu:** thêm 1 sản phẩm, tải lại trang, vẫn còn." |
| Giao cả app trong một lệnh | Mỗi lần một tính năng, kiểm tra xong mới làm tiếp |
| Tin câu "Xong rồi!" | Yêu cầu **báo cáo hoàn thành**: đã kiểm chứng gì, bằng chứng, phần nào *chưa* xong |

## Script kiểm tra

```bash
node scripts/no-fake/check.mjs             # quét cả dự án
node scripts/no-fake/check.mjs --changed   # chỉ file đã sửa + file mới
node scripts/no-fake/check.mjs --staged    # file đã stage (git hook dùng cái này)
node scripts/no-fake/check.mjs --json      # cho công cụ khác đọc
node scripts/no-fake/check.mjs --lang vi   # thông báo tiếng Việt (hoặc đặt NOFAKE_LANG=vi)
```

Mã thoát: `0` = sạch, `1` = có code giả, `2` = sai cú pháp lệnh.

| Luật | Mức | Bắt được |
|---|---|---|
| `mock-data` | lỗi | `mockProducts`, `fakeUsers`, `DUMMY_DATA`, `hardcodedList`… trong code app |
| `empty-handler` | lỗi | `onClick={() => {}}` |
| `log-only-handler` | lỗi | `onClick={() => console.log(...)}`, `onClick={() => alert(...)}` |
| `fake-latency` | lỗi | `setTimeout(() => resolve(data))` giả làm API |
| `todo-marker` | lỗi | `TODO`, `FIXME`, `HACK` |
| `not-implemented` | lỗi | "not implemented", "coming soon", "đang phát triển", "chưa triển khai", "sắp ra mắt" |
| `lorem-ipsum` | lỗi | Chữ lorem ipsum |
| `placeholder-secret` | lỗi | `YOUR_API_KEY`, `api.example.com`, `<your-token>` |
| `hardcoded-secret` | lỗi | Key Stripe/OpenAI/AWS/GitHub và JWT viết thẳng trong code |
| `env-committed` | lỗi | File `.env` bị đưa vào git |
| `resolved-literal` | cảnh báo | `Promise.resolve([...])` thay cho gọi API |
| `alert-call` | cảnh báo | `alert()` dùng để giả thông báo thành công |
| `random-data` | cảnh báo | `Math.random() * 1000` tạo số liệu giả |

**Tự động bỏ qua** (ở đây dùng mock là hợp lệ): file test/spec, thư mục `tests/`, `e2e/`, `__mocks__/`, fixtures, stories, file seed, migrations, `node_modules`, thư mục build.

**Bỏ qua một dòng**, chỉ khi có người duyệt, và bắt buộc ghi lý do:

```ts
// no-fake-ignore: nội dung demo đã được chủ sản phẩm duyệt
const DEMO_BANNER = ['Chào mừng'];
```

Những dòng được bỏ qua vẫn hiện trong kết quả để người review nhìn thấy.

**Cấu hình** (không bắt buộc): tạo file `nofake.config.json` ở thư mục gốc dự án:

```json
{
  "exclude": ["legacy", "src/generated"],
  "rules": { "alert-call": "off", "todo-marker": "warn" },
  "extensions": [".ts", ".tsx"]
}
```

## Giới hạn, nên đọc

- **Quét chữ không bắt được mọi thứ.** AI có thể đổi tên `mockData` thành `items`, hoặc chỉ cập nhật state trên giao diện mà không lưu. Lưới an toàn thật sự là **test lưu dữ liệu**: *làm hành động → tải lại → dữ liệu vẫn còn*. Skill yêu cầu AI viết loại test này. Xem [`kit/skill/references/e2e-persistence.md`](kit/skill/references/e2e-persistence.md).
- **Rules là lời dặn, hook và CI mới là cưỡng chế.** Hãy bật bảo vệ nhánh main để CI phải qua thì mới được merge.
- Tên thư mục của Antigravity đã từng thay đổi (`.agent/` → `.agents/`). Bộ này dùng `.agents/` theo tài liệu hiện tại. Bản cũ vẫn đọc `.agent/`: nếu bản của bạn không nhận skill, hãy chép skill sang đó.

## Hỏi đáp

**Chạy được trên Windows không?** Được. Mọi thứ đều viết bằng Node.js thuần. Git hook chạy trong shell của Git for Windows.

**Dự án cũ đã có rất nhiều TODO, có bị chặn hết không?** Không. Git hook và hook của Claude Code chỉ xét các file *đang sửa*. Khi nào muốn dọn dẹp thì chạy quét toàn bộ, hoặc thêm thư mục cũ vào `exclude`.

**Nâng cấp thế nào?** Chạy lại lệnh `init`. File của bộ kit được cập nhật, phần bạn tự sửa ở chỗ khác được giữ nguyên.

**Gỡ cài đặt thế nào?** Xóa `scripts/no-fake/`, `.agents/skills/no-fake-code/`, `.agents/workflows/build-real.md`, `.claude/skills/no-fake-code/`, `.githooks/pre-commit`, `.github/workflows/no-fake.yml`, các mục `<!-- no-fake-code -->` trong `AGENTS.md`/`CLAUDE.md`, Stop hook trong `.claude/settings.json`, các script `check:fake`/`prepare`, rồi chạy `git config --unset core.hooksPath`.

## Đóng góp

Bạn thấy một kiểu code giả mà script chưa bắt được, hoặc bị báo nhầm? Hãy [mở issue](https://github.com/DoTienSy/no-fake-code/issues) kèm đoạn code mẫu, hoặc gửi pull request có thêm test trong `test/check.test.mjs`. Chạy `npm test` trước khi gửi. Xem [CONTRIBUTING.md](CONTRIBUTING.md).

Nếu bộ này giúp bạn tránh được một app "toàn đồ giả", hãy bấm ⭐ để nhiều người khác tìm thấy nó.

## Giấy phép

[MIT](LICENSE)
