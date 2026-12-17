# Tài liệu & Sơ đồ Kiến trúc Hệ thống – Trung tâm Anh ngữ ABC (DT06)

> Tài liệu mô tả kiến trúc tổng thể, cấu trúc phân tầng mã nguồn, luồng xử lý giao dịch nguyên tử và cơ chế lưu trữ – sao lưu đa lớp của hệ thống **ABC English** ([vite.config.js](../vite.config.js), [src/main.jsx](../src/main.jsx), [src/store.jsx](../src/store.jsx), [src/lib/rules.js](../src/lib/rules.js), [src/lib/backup.js](../src/lib/backup.js)).
> Tài liệu nghiệp vụ & CSDL liên quan: [docs/USECASE.md](./USECASE.md).

---

## 1. Tổng quan phong cách kiến trúc

Hệ thống được thiết kế theo mô hình **Client-Side Layered Architecture (Kiến trúc phân tầng phía trình duyệt, Local-First)** kết hợp **Dual-Build Pipeline** (hai bản đóng gói tách biệt từ cùng một mã nguồn bằng Vite 8 + React 19 + Tailwind CSS 4):

1. **Phần mềm quản lý nội bộ (`npm run build` → `dist`, cổng `5173`):** chạy hoàn toàn trên trình duyệt tại máy trung tâm, không phụ thuộc máy chủ backend; toàn bộ luật nghiệp vụ nằm trong tầng thuần JavaScript (`src/lib/rules.js`) tách biệt hoàn toàn với React/DOM để có thể kiểm thử độc lập trên Node.js (`127` ca kiểm thử).
2. **Cổng tuyển sinh công khai (`npm run build:web` → `dist-web`, cổng `5180`):** chỉ đóng gói giao diện tuyển sinh tĩnh (`web.jsx` + `landing.jsx`), không chứa mã quản trị hay dữ liệu nội bộ; đọc danh mục công khai từ `public/site-data.json` và gửi đăng ký tư vấn tới dịch vụ tiếp nhận bên ngoài (`SITE.lead.endpoint`).

---

## 2. Sơ đồ Kiến trúc tổng thể (4 tầng & 2 chế độ triển khai)

```mermaid
flowchart TB
    subgraph USERS["Người dùng & Tác nhân"]
        STAFF["Nhân viên nội bộ (QL hệ thống, QL cơ sở, Ghi danh, Kế toán, GV, Chủ TT)"]
        GUEST["Khách hàng / Phụ huynh"]
        DEVTEST["Kiểm thử tự động (Node.js: npm test)"]
    end

    subgraph INTERNAL["Bản Phần mềm Nội bộ (dist - localhost:5173)"]
        direction TB
        subgraph L1["1. Tầng Trình diễn (Presentation / UI Layer)"]
            APP["App.jsx (Hash Router, Shell Menu, ErrorBoundary)"]
            PAGES["Các trang nghiệp vụ (pages.jsx, admission.jsx, master.jsx, ops.jsx, public.jsx)"]
            UICOMP["UI & Biểu mẫu (ui.jsx, forms.jsx, charts.jsx, icons.jsx, fx.jsx)"]
            APP --> PAGES
            PAGES --> UICOMP
        end

        subgraph L2["2. Tầng Trạng thái, Phân phạm vi & Giao dịch (State & Coordination Layer)"]
            STORE["store.jsx (StoreProvider, commit, multi-tab sync, toasts, modal)"]
            BRANCH["branch-db.js (branchView & mergeBranchView cho QL cơ sở)"]
            AUDIT["audit.js (diffDb & recordAudit tự động)"]
            LOCK["lockout.js (Khóa đăng nhập sai 5 lần / 5 phút)"]
            STORE --> BRANCH
            STORE --> AUDIT
            STORE --> LOCK
        end

        subgraph L3["3. Tầng Nghiệp vụ cốt lõi (Domain / Service Layer - Thuần JS)"]
            RULES["rules.js (Luật nghiệp vụ R.*, phân quyền PERMS, giao dịch R.atomic, CFG)"]
            ACCESS["access.js (ROLE_MENU, kiểm tra phạm vi cơ sở)"]
            BAL["balance.js (Sổ cái & phân bổ nguồn số dư)"]
            UTILS["Tiện ích nghiệp vụ (xlsx.js, leads-import.js, util.js, site-data.js, seed.js)"]
            RULES --> ACCESS
            RULES --> BAL
            RULES --> UTILS
        end

        subgraph L4["4. Tầng Lưu trữ & Sao lưu 3 lớp (Persistence & Backup Layer)"]
            LS[("localStorage (CSDL chính: 20 bảng + meta)")]
            SS[("sessionStorage (Phiên đăng nhập)")]
            IDB[("IndexedDB (10 bản chụp snapshot tự động)")]
            FS[("Thư mục cục bộ / File JSON (File System Access API - 30 ngày)")]
            VALID["backup-data.js (validateBackup kiểm định khóa ngoại)"]
            BK["backup.js (Sao lưu định kỳ & khôi phục)"]
            BK --> IDB
            BK --> FS
            BK --> VALID
        end

        L1 --> L2
        L1 --> L3
        L2 --> L3
        L2 --> L4
        L4 --> LS
    end

    subgraph PUBLICWEB["Bản Website Tuyển sinh Công khai (dist-web - cổng 5180)"]
        WEBAPP["web.jsx + pages/landing.jsx + site.config.js"]
        SITEDATA[("public/site-data.json (Dữ liệu công khai)")]
        LEADAPI["Dịch vụ nhận Lead bên ngoài (SITE.lead.endpoint / Google Sheets)"]
        WEBAPP --> SITEDATA
        WEBAPP --> LEADAPI
    end

    STAFF --> APP
    GUEST --> WEBAPP
    DEVTEST --> RULES
    UTILS -.->|"Xuất dữ liệu website"| SITEDATA
```

---

## 3. Sơ đồ Luồng xử lý Giao dịch nghiệp vụ (Data Flow & Transaction)

Sơ đồ dưới đây minh họa cách một thao tác ghi dữ liệu (ví dụ: ghi danh, thu học phí, duyệt bảo lưu) đi qua các tầng để đảm bảo **an toàn phân quyền**, **tính nguyên tử (atomic rollback)**, **cô lập cơ sở**, **chống xung đột đa tab** và **sao lưu tự động**:

```mermaid
sequenceDiagram
    actor U as "Người dùng (UI)"
    participant P as "Page / Form (UI Layer)"
    participant R as "rules.js (Domain Layer)"
    participant S as "store.jsx (State Layer)"
    participant B as "branch-db.js & audit.js"
    participant LS as "localStorage (CSDL)"
    participant BK as "backup.js (IDB & File)"

    U->>P: Thực hiện thao tác nghiệp vụ (VD: Thu học phí / Duyệt đơn)
    P->>R: Gọi hàm R.<action>(visibleDb, user, payload)
    R->>R: R.need(user, perm) kiểm tra vai trò
    R->>R: R.atomic() chụp trạng thái trước giao dịch
    alt Vi phạm quy tắc nghiệp vụ hoặc lỗi dữ liệu
        R-->>R: Hoàn tác toàn bộ thay đổi trên bộ nhớ
        R-->>P: Ném RuleError với thông báo cụ thể
        P-->>U: Hiển thị thông báo lỗi trên biểu mẫu
    else Hợp lệ
        R-->>P: Trả kết quả thành công
        P->>S: Gọi commit(actionLabel)
        S->>LS: Đọc meta.rev kiểm tra có tab khác ghi trước không
        alt Phát hiện tab khác vừa cập nhật (rev lệch)
            S->>LS: Nạp lại dữ liệu mới nhất (reload)
            S-->>U: Cảnh báo xung đột và giữ nguyên dữ liệu mới
        else Đồng bộ hợp lệ
            S->>B: mergeBranchView (nếu là QL cơ sở) + recordAudit (diffDb)
            S->>LS: Tăng meta.rev và ghi JSON vào localStorage
            S->>BK: Chạy nền Backup.auto() (IndexedDB + thư mục máy)
            S-->>P: Tăng state version (ver + 1) để React render lại
            P-->>U: Đóng hộp thoại & hiện Toast thành công
        end
    end
```

---

## 4. Sơ đồ Kiến trúc Lưu trữ, Đồng bộ Đa tab & Sao lưu 3 lớp

```mermaid
flowchart LR
    subgraph BROWSER["Trình duyệt trên máy Trung tâm (Origin: http://localhost:5173)"]
        TAB1["Tab 1: Quản lý / Ghi danh"]
        TAB2["Tab 2: Kế toán / Báo cáo"]
        LS[("localStorage: abc_center_db_react_v1")]
        CORRUPT[("localStorage: ..._corrupt_<timestamp>")]
        IDB[("IndexedDB: abc_center_backups (10 snapshot + 3 bản trước khôi phục)")]

        TAB1 <-->|"Ghi có kiểm tra meta.rev"| LS
        TAB2 <-->|"Lắng nghe sự kiện storage (tự đồng bộ)"| LS
        LS -.->|"Lưu giữ bản gốc nếu JSON lỗi"| CORRUPT
        TAB1 -->|"Mỗi 30 phút / khi thao tác quan trọng"| IDB
    end

    subgraph LOCALDISK["Ổ đĩa máy tính / Lưu trữ ngoài"]
        FOLDER[("Thư mục sao lưu tự động (abc-backup-YYYY-MM-DD.json, giữ 30 ngày)")]
        MANUAL[("Tệp JSON xuất/nạp thủ công (USB / Google Drive / Ổ D)")]
        EXCEL[("Tệp Excel .xlsx & Mẫu in A4/A5")]
    end

    TAB1 -->|"File System Access API (Chrome/Edge)"| FOLDER
    TAB1 <-->|"Xuất / Nạp + validateBackup()"| MANUAL
    TAB1 -->|"xlsx.js / window.print()"| EXCEL
```

---

## 5. Phân rã trách nhiệm các mô-đun chính trong mã nguồn

| Tầng kiến trúc | Tệp / Thư mục | Trách nhiệm chính |
| :--- | :--- | :--- |
| **Build & Entry** | `vite.config.js`, `src/main.jsx`, `src/web.jsx` | Tách 2 chế độ đóng gói (`dist` nội bộ cổng `5173` và `dist-web` công khai cổng `5180`), chèn SEO meta, `robots.txt`, `sitemap.xml` cho bản web. |
| **Presentation** | `src/App.jsx`, `src/ui.jsx`, `src/forms.jsx`, `src/charts.jsx`, `src/pages/*` | Định tuyến theo hash (`#/app/...`), thanh điều hướng theo vai trò, biểu mẫu nghiệp vụ, biểu đồ SVG tĩnh, giao diện Tailwind CSS 4 và cổng tuyển sinh. |
| **State & Scope** | `src/store.jsx`, `src/lib/branch-db.js`, `src/lib/audit.js`, `src/lib/lockout.js` | Quản lý trạng thái React toàn cục, lọc & hợp nhất dữ liệu theo cơ sở (`branchView`/`mergeBranchView`), đồng bộ đa tab, ghi nhật ký `audit` tự động và khóa đăng nhập sai. |
| **Domain Logic** | `src/lib/rules.js`, `src/lib/access.js`, `src/lib/balance.js`, `src/lib/seed.js` | Toàn bộ quy tắc nghiệp vụ đào tạo/tài chính, ma trận quyền `PERMS`, giao dịch nguyên tử `R.atomic`, sổ số dư & dữ liệu khởi tạo mẫu. |
| **I/O & Integration** | `src/lib/xlsx.js`, `src/lib/leads-import.js`, `src/lib/util.js`, `src/lib/site-data.js`, `src/lib/lead.js` | Đọc/ghi tệp `.xlsx`/CSV trực tiếp bằng JS, in biên lai A5 / phiếu kết quả A4 / chứng nhận, xuất `site-data.json` và gửi form Lead công khai. |
| **Persistence & Backup** | `src/lib/backup.js`, `src/lib/backup-data.js` | Lưu snapshot vào `IndexedDB`, tự động ghi tệp JSON ra thư mục máy qua File System Access API và kiểm định toàn vẹn 20 bảng trước khi nạp khôi phục. |
| **Verification** | `run-tests.js`, `src/lib/tests.js` | Bộ 127 ca kiểm thử nghiệp vụ chạy trực tiếp trên Node.js kiểm chứng toàn bộ tầng `src/lib/*`. |

---

## 6. Lộ trình mở rộng kiến trúc (Từ Local-First sang Client-Server)

Nhờ tầng nghiệp vụ (`src/lib/rules.js`) và tầng dữ liệu (`src/store.jsx` + `src/lib/backup-data.js`) đã được tách biệt rạch ròi với giao diện:
- **Hiện tại:** phù hợp vận hành nội bộ trên **1 máy, 1 trình duyệt**, chi phí triển khai bằng 0, không cần cài đặt máy chủ hay hệ quản trị CSDL.
- **Khi mở rộng nhiều máy / nhiều chi nhánh dùng đồng thời:** giữ nguyên toàn bộ tầng UI (`src/pages/*`, `src/ui.jsx`, `src/forms.jsx`), thay cơ chế đọc/ghi `localStorage` trong `src/store.jsx` bằng lời gọi REST API tới Backend (.NET / Node.js) + CSDL quan hệ (SQL Server / PostgreSQL ánh xạ trực tiếp từ 20 bảng trong [docs/USECASE.md](./USECASE.md)), đồng thời chuyển xác thực và phân quyền `PERMS` sang kiểm tra phía máy chủ (JWT/Session).
