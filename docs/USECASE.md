# Tài liệu Đặc tả & Sơ đồ Use Case – Trung tâm Anh ngữ ABC (DT06)

> Tài liệu mô tả các tác nhân, sơ đồ Use Case (tổng quát và chi tiết theo từng phân hệ), đặc tả luồng xử lý và quy tắc nghiệp vụ cốt lõi của hệ thống **Quản lý Đào tạo – Trung tâm Tiếng Anh ABC**, được tổng hợp trực tiếp từ mã nguồn nghiệp vụ ([rules.js](../src/lib/rules.js), [access.js](../src/lib/access.js), [App.jsx](../src/App.jsx)).

---

## 1. Tổng quan hệ thống & Tác nhân (Actors)

Hệ thống phục vụ hoạt động vận hành đào tạo toàn diện của Trung tâm Tiếng Anh ABC gồm hai khối chính:
1. **Phần mềm quản lý nội bộ:** quản lý tuyển sinh, học viên, lớp học, thời khóa biểu, điểm danh, bảng điểm, chấm công, học phí, thu chi và báo cáo (hỗ trợ phân quyền theo vai trò và theo cơ sở).
2. **Cổng tuyển sinh công khai (`build:web`):** giới thiệu khóa học, lịch khai giảng, đội ngũ giảng viên và tiếp nhận đăng ký tư vấn / học thử / kiểm tra trình độ.

### 1.1. Danh sách tác nhân

| Mã | Tác nhân | Vai trò hệ thống | Phạm vi & trách nhiệm chính |
| :--- | :--- | :--- | :--- |
| **A1** | **Quản lý toàn hệ thống** | `manager` (không gắn cơ sở) | Toàn quyền quản trị đào tạo, danh mục gốc, nhân sự, phân công quản lý cơ sở, duyệt yêu cầu, chấm công, tài chính, sao lưu/khôi phục và xử lý hồ sơ liên cơ sở. |
| **A2** | **Quản lý cơ sở** | `manager` (gắn `branchId`) | Kế thừa quyền quản lý đào tạo trong phạm vi cơ sở được giao (lớp, lịch, học viên, tư vấn, học phí, thu chi, duyệt yêu cầu, báo cáo, nhật ký cơ sở); không thao tác **Nhân viên** và **Danh mục** hệ thống. |
| **A3** | **Nhân viên ghi danh** | `enroll` | Quản lý khách tư vấn (Lead), lịch hẹn tư vấn/học thử/kiểm tra đầu vào, quản lý hồ sơ học viên, ghi danh, tạo đơn yêu cầu đặc biệt, học lại sau bảo lưu, nhắc phụ huynh. |
| **A4** | **Kế toán** | `accountant` | Thu học phí, chia đợt đóng, in biên lai, hủy phiếu thu, hoàn tiền từ số dư, ghi nhận thu chi & lãi/lỗ, xem bảng thù lao, nhắc học phí, xem báo cáo. |
| **A5** | **Giáo viên** | `teacher` | Xem lịch dạy và thống kê ca dạy, điểm danh buổi học, nhập điểm BTVN và điểm thi 4 kỹ năng, viết nhận xét học viên và in phiếu kết quả học tập. |
| **A6** | **Chủ trung tâm** | `owner` | Quyền **chỉ xem (Read-only)** trên toàn bộ số liệu tổng quan, lớp học, lịch, học viên, học phí, thu chi, báo cáo, tư vấn và nhật ký; mọi thao tác ghi đều bị chặn. |
| **A7** | **Khách / Phụ huynh (Web công khai)** | Tác nhân ngoài (`build:web`, không đăng nhập nội bộ) | Tra cứu khóa học, lớp sắp khai giảng, học phí, cơ sở và gửi yêu cầu tư vấn / học thử / kiểm tra đầu vào trên website tuyển sinh công khai. |

### 1.1b. Tài khoản demo (mật khẩu `123456`)

| Tên đăng nhập | Vai trò | Ghi chú |
| :--- | :--- | :--- |
| `quanlydaotao` | Quản lý toàn hệ thống | Đổi tên từ `quanly` ở bản nâng cấp |
| `quanlycoso1`, `quanlycoso2`… | Quản lý cơ sở | Tạo ở mục *Nhân viên → Quản lý theo cơ sở* |
| `ghidanh` | Nhân viên ghi danh | — |
| `ketoan` | Kế toán | — |
| `gv1`, `gv2` | Giáo viên | Liên kết hồ sơ giáo viên |
| `chutrungtam` | Chủ trung tâm (chỉ xem) | Tạo sẵn trong dữ liệu demo |

### 1.2. Ma trận phân quyền nghiệp vụ

| Phân hệ / Quyền (`PERMS`) | QL Hệ thống | QL Cơ sở | Ghi danh | Kế toán | Giáo viên | Chủ trung tâm |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Quản trị nhân sự & danh mục (`master`) | Ghi | — | — | — | — | — |
| Quản lý lớp học & xếp lịch (`klass`) | Ghi | Ghi (CS) | Xem | — | — | Xem |
| Phê duyệt đơn & chấm công (`approve`) | Ghi | Ghi (CS) | — | — | — | — |
| Quản lý tư vấn & học viên (`lead`, `student`) | Ghi | Ghi (CS) | Ghi | — | — | Xem |
| Ghi danh & tạo đơn yêu cầu (`enroll`, `request`) | Ghi | Ghi (CS) | Ghi | Xem (ĐK) | — | Xem |
| Giảm học phí / học bổng (`discount`) | Ghi | Ghi (CS) | — | — | — | Xem |
| Thu phí, hoàn tiền, chia đợt (`pay`) | Ghi | Ghi (CS) | — | Ghi | — | Xem |
| Thu chi & lãi/lỗ (`finance`) | Ghi | Ghi (CS) | — | Ghi | — | Xem |
| Điểm danh, điểm số, nhận xét (`attend`) | Ghi | Ghi (CS) | — | — | Ghi (lớp dạy) | Xem |
| Nhắc phụ huynh (`remind`) | Ghi | Ghi (CS) | Ghi | Ghi | — | — |
| Báo cáo & Nhật ký (`report`, `audit`) | Xem | Xem (CS) | — | Xem (BC) | — | Xem |

---

## 2. Sơ đồ Use Case tổng quát

```mermaid
flowchart LR
    GUEST["Khách / Phụ huynh (Web công khai)"]
    ENROLL["Nhân viên ghi danh"]
    ACC["Kế toán"]
    TCH["Giáo viên"]
    BMGR["Quản lý cơ sở"]
    SMGR["Quản lý toàn hệ thống"]
    OWNER["Chủ trung tâm (Chỉ xem)"]

    SMGR -.->|"Kế thừa"| BMGR

    subgraph SYS["Hệ thống Quản lý Đào tạo – ABC English"]
        direction TB
        P0(["UC-00: Đăng nhập, Đổi mật khẩu & Việc cần làm"])
        P1(["Phân hệ 1: Tuyển sinh, Tư vấn & Học viên"])
        P2(["Phân hệ 2: Quản lý Lớp học & Thời khóa biểu"])
        P3(["Phân hệ 3: Ghi danh & Yêu cầu đặc biệt"])
        P4(["Phân hệ 4: Học phí, Số dư & Tài chính"])
        P5(["Phân hệ 5: Điểm danh, Bảng điểm & Chấm công"])
        P6(["Phân hệ 6: Quản trị hệ thống, Nhắc việc & Báo cáo"])
    end

    GUEST --> P1

    ENROLL --> P0
    ENROLL --> P1
    ENROLL --> P3
    ENROLL --> P6

    ACC --> P0
    ACC --> P4
    ACC --> P6

    TCH --> P0
    TCH --> P5

    BMGR --> P0
    BMGR --> P1
    BMGR --> P2
    BMGR --> P3
    BMGR --> P4
    BMGR --> P5
    BMGR --> P6

    SMGR --> P6

    OWNER --> P0
    OWNER -.->|"Chỉ xem"| P1
    OWNER -.->|"Chỉ xem"| P2
    OWNER -.->|"Chỉ xem"| P3
    OWNER -.->|"Chỉ xem"| P4
    OWNER -.->|"Chỉ xem"| P6
```

---

## 3. Sơ đồ Use Case chi tiết theo phân hệ nghiệp vụ cốt lõi

### 3.1. Phân hệ 1: Tuyển sinh, Tư vấn & Quản lý Học viên

```mermaid
flowchart LR
    GUEST["Khách / Phụ huynh (Web công khai)"]
    ENROLL["Nhân viên ghi danh"]
    MGR["Quản lý đào tạo"]

    subgraph SUB1["Phân hệ Tuyển sinh & Học viên"]
        direction TB
        UC01(["UC-01: Gửi đăng ký tư vấn / học thử"])
        UC02(["UC-02: Tiếp nhận & quản lý khách tư vấn"])
        UC03(["UC-03: Ghi nhận liên hệ & đặt lịch hẹn"])
        UC04(["UC-04: Cập nhật kết quả kiểm tra đầu vào"])
        UC05(["UC-05: Chuyển đổi khách thành học viên"])
        UC06(["UC-06: Quản lý hồ sơ & nhập Excel học viên"])
        UC02B(["Nhập danh sách tư vấn từ Excel/CSV"])
        UC03B(["Kiểm tra trùng lịch nhân viên tư vấn"])
    end

    GUEST --> UC01
    ENROLL --> UC02
    ENROLL --> UC03
    ENROLL --> UC04
    ENROLL --> UC05
    ENROLL --> UC06
    MGR --> UC02
    MGR --> UC05
    MGR --> UC06

    UC01 -.->|"Tạo hồ sơ"| UC02
    UC02B -.->|"«extend»"| UC02
    UC03 -.->|"«include»"| UC03B
    UC05 -.->|"«include»"| UC06
    UC04 -.->|"«extend»"| UC05
```

### 3.2. Phân hệ 2: Quản lý Lớp học & Thời khóa biểu

```mermaid
flowchart LR
    MGR["Quản lý đào tạo"]
    ENROLL["Nhân viên ghi danh"]
    TCH["Giáo viên"]

    subgraph SUB2["Phân hệ Lớp học & Lịch học"]
        direction TB
        UC07(["UC-07: Tạo / sửa / xóa lớp học Nháp"])
        UC08(["UC-08: Xếp lịch học & phân công GV/Phòng"])
        UC09(["UC-09: Mở đăng ký lớp học"])
        UC10(["UC-10: Xác nhận mở lớp đang học"])
        UC11(["UC-11: Đổi lịch buổi học & đổi GV hàng loạt"])
        UC12(["UC-12: Dời lịch nghỉ lễ hàng loạt"])
        UC13(["UC-13: Kết thúc hoặc hủy lớp học"])
        UC13V(["UC-13V: Xem thời khóa biểu & chi tiết lớp"])
        CHK_RES(["Kiểm tra trùng phòng, GV, trợ giảng & lịch rảnh"])
        CHK_CAP(["Kiểm tra sĩ số tối thiểu/tối đa & sức chứa phòng"])
        CHK_STU(["Kiểm tra trùng lịch học viên"])
        VIEW_MX(["Hiển thị ma trận Sáng/Chiều/Tối & 4 trạng thái buổi học"])
    end

    MGR --> UC07
    MGR --> UC08
    MGR --> UC09
    MGR --> UC10
    MGR --> UC11
    MGR --> UC12
    MGR --> UC13
    ENROLL --> UC13V
    TCH --> UC13V

    UC08 -.->|"«include»"| CHK_RES
    UC08 -.->|"«include»"| CHK_CAP
    UC10 -.->|"«include»"| CHK_CAP
    UC11 -.->|"«include»"| CHK_RES
    UC11 -.->|"«include»"| CHK_STU
    UC12 -.->|"«include»"| CHK_RES
    UC12 -.->|"«include»"| CHK_STU
    UC13V -.->|"«include»"| VIEW_MX
```

### 3.3. Phân hệ 3: Ghi danh & Xử lý Yêu cầu đặc biệt

```mermaid
flowchart LR
    ENROLL["Nhân viên ghi danh"]
    MGR["Quản lý đào tạo"]

    subgraph SUB3["Phân hệ Ghi danh & Yêu cầu đặc biệt"]
        direction TB
        UC14(["UC-14: Đăng ký học vào lớp"])
        UC15(["UC-15: Đăng ký tiếp khóa mới"])
        UC16(["UC-16: Tạo yêu cầu bảo lưu"])
        UC17(["UC-17: Tạo yêu cầu chuyển lớp"])
        UC18(["UC-18: Tạo yêu cầu học bù"])
        UC19(["UC-19: Tạo yêu cầu hủy đăng ký"])
        UC20(["UC-20: Phê duyệt / Từ chối yêu cầu"])
        UC21(["UC-21: Xếp lớp học lại sau bảo lưu"])
        CHK_EN(["Kiểm tra sĩ số, trình độ, trùng lịch HV"])
        SETTLE(["Tính học phí buổi đã học & cập nhật số dư"])
        AUTO_EXP(["Tự động hết hạn giữ chỗ 7 ngày & hạn bảo lưu"])
    end

    ENROLL --> UC14
    ENROLL --> UC15
    ENROLL --> UC16
    ENROLL --> UC17
    ENROLL --> UC18
    ENROLL --> UC19
    ENROLL --> UC21

    MGR --> UC14
    MGR --> UC15
    MGR --> UC20
    MGR --> UC21

    UC14 -.->|"«include»"| CHK_EN
    UC15 -.->|"«include»"| UC14
    UC21 -.->|"«include»"| UC14
    UC17 -.->|"«include»"| CHK_EN
    UC18 -.->|"«include»"| CHK_EN
    UC20 -.->|"«include»"| SETTLE
    AUTO_EXP -.->|"«extend»"| UC14
```

### 3.4. Phân hệ 4: Học phí, Công nợ, Số dư & Tài chính

```mermaid
flowchart LR
    ACC["Kế toán"]
    MGR["Quản lý đào tạo"]
    OWNER["Chủ trung tâm"]

    subgraph SUB4["Phân hệ Học phí & Tài chính"]
        direction TB
        UC22(["UC-22: Thu học phí & xác nhận chỗ"])
        UC23(["UC-23: In biên lai thu học phí A5"])
        UC24(["UC-24: Thiết lập giảm học phí / học bổng"])
        UC25(["UC-25: Lập kế hoạch chia đợt đóng phí"])
        UC26(["UC-26: Hủy phiếu thu học phí"])
        UC27(["UC-27: Hoàn tiền từ số dư học viên"])
        UC28(["UC-28: Ghi nhận & hủy khoản chi"])
        UC29(["UC-29: Xem lãi/lỗ & bảng thù lao"])
        UPD_LED(["Ghi sổ số dư và nhật ký hệ thống"])
    end

    ACC --> UC22
    ACC --> UC23
    ACC --> UC25
    ACC --> UC26
    ACC --> UC27
    ACC --> UC28
    ACC --> UC29

    MGR --> UC22
    MGR --> UC24
    MGR --> UC25
    MGR --> UC26
    MGR --> UC27
    MGR --> UC28
    MGR --> UC29

    OWNER -.->|"Chỉ xem"| UC29

    UC23 -.->|"«extend»"| UC22
    UC22 -.->|"«include»"| UPD_LED
    UC26 -.->|"«include»"| UPD_LED
    UC27 -.->|"«include»"| UPD_LED
```

### 3.5. Phân hệ 5: Giảng dạy, Điểm danh, Bảng điểm & Chấm công

```mermaid
flowchart LR
    TCH["Giáo viên"]
    MGR["Quản lý đào tạo"]
    ACC["Kế toán"]

    subgraph SUB5["Phân hệ Đào tạo & Chấm công"]
        direction TB
        UC30(["UC-30: Điểm danh & nhập điểm BTVN"])
        UC31(["UC-31: Nhập điểm thi đầu vào & cuối kỳ"])
        UC32(["UC-32: Viết nhận xét & in phiếu kết quả A4"])
        UC33(["UC-33: Cấp & in giấy chứng nhận hoàn thành"])
        UC34(["UC-34: Xem lịch dạy & thống kê ca dạy"])
        UC35(["UC-35: Xác nhận ca dạy & trợ giảng"])
        UC36(["UC-36: Tổng hợp bảng thù lao GV/TG"])
        CHK_CERT(["Kiểm tra hoàn thành lớp & chuyên cần >= 80%"])
        CHK_EDIT(["Kiểm tra hạn sửa 7 ngày & lý do"])
    end

    TCH --> UC30
    TCH --> UC31
    TCH --> UC32
    TCH --> UC34

    MGR --> UC30
    MGR --> UC31
    MGR --> UC32
    MGR --> UC33
    MGR --> UC35
    MGR --> UC36

    ACC --> UC36

    UC30 -.->|"«include»"| CHK_EDIT
    UC33 -.->|"«include»"| CHK_CERT
    UC36 -.->|"«include»"| UC35
```

### 3.6. Phân hệ 6: Quản trị hệ thống, Nhắc việc, Báo cáo & Sao lưu

```mermaid
flowchart LR
    SMGR["Quản lý toàn hệ thống"]
    BMGR["Quản lý cơ sở"]
    ENROLL["Nhân viên ghi danh"]
    ACC["Kế toán"]
    OWNER["Chủ trung tâm"]

    subgraph SUB6["Phân hệ Quản trị, Báo cáo & Hỗ trợ"]
        direction TB
        UC37(["UC-37: Quản lý tài khoản nhân viên & QL cơ sở"])
        UC38(["UC-38: Quản lý danh mục gốc & định mức GV/TG"])
        UC39(["UC-39: Xuất dữ liệu website tuyển sinh"])
        UC40(["UC-40: Nhắc phụ huynh & đánh dấu đã gửi"])
        UC41(["UC-41: Xem báo cáo đào tạo, tuyển sinh, tài chính"])
        UC42(["UC-42: Xuất file Excel dữ liệu nghiệp vụ"])
        UC43(["UC-43: Tra cứu nhật ký hoạt động"])
        UC44(["UC-44: Sao lưu tự động & khôi phục dữ liệu"])
    end

    SMGR --> UC37
    SMGR --> UC38
    SMGR --> UC39
    SMGR --> UC44

    BMGR --> UC40
    BMGR --> UC41
    BMGR --> UC42
    BMGR --> UC43

    ENROLL --> UC40
    ACC --> UC40
    ACC --> UC41
    ACC --> UC42
    OWNER -.->|"Chỉ xem"| UC41
    OWNER -.->|"Chỉ xem"| UC43
```

---

## 4. Sơ đồ vòng đời trạng thái nghiệp vụ cốt lõi

### 4.1. Vòng đời Lớp học (`classes.status`)

```mermaid
stateDiagram-v2
    [*] --> Nhap : Tạo lớp (UC-07)
    Nhap --> MoDangKy : Xếp lịch + Mở đăng ký (UC-08, UC-09)
    Nhap --> [*] : Xóa lớp Nháp
    MoDangKy --> DangHoc : Xác nhận mở lớp (sĩ số xác nhận >= 10)
    MoDangKy --> DaHuy : Hủy lớp (hoàn tiền đã đóng vào số dư)
    DangHoc --> KetThuc : Kết thúc lớp (đã dạy >= 1 buổi)
    DangHoc --> DaHuy : Hủy lớp trống chưa dạy (0 buổi đã học & 0 HV xác nhận, hoàn đủ vào số dư)
    KetThuc --> [*]
    DaHuy --> [*]
```

### 4.2. Vòng đời Đăng ký học (`enrollments.status`)

```mermaid
stateDiagram-v2
    [*] --> ChoDongPhi : Ghi danh vào lớp (UC-14)
    ChoDongPhi --> DaXacNhan : Thu học phí đạt >= 50% (UC-22)
    ChoDongPhi --> DaHuy : Hết hạn giữ chỗ 7 ngày / Duyệt hủy / Lớp kết thúc chưa đóng đủ 50%
    ChoDongPhi --> DaChuyenLop : Duyệt chuyển lớp (UC-20)
    DaXacNhan --> ChoDongPhi : Hủy phiếu thu làm tổng đóng < 50% (UC-26)
    DaXacNhan --> HoanThanh : Lớp kết thúc (UC-13)
    DaXacNhan --> BaoLuu : Duyệt bảo lưu (đã học <= 50% buổi), chốt phí buổi đã học
    DaXacNhan --> DaChuyenLop : Duyệt chuyển lớp cùng trình độ
    DaXacNhan --> DaHuy : Duyệt hủy đăng ký giữa chừng
    BaoLuu --> [*] : Học lại tạo đăng ký mới (UC-21), nợ buổi đã học vẫn thu được
    HoanThanh --> [*]
    DaChuyenLop --> [*]
    DaHuy --> [*]
```

---

## 5. Đặc tả chi tiết các Use Case cốt lõi

### UC-00: Đăng nhập, Khóa tạm thời & Đổi mật khẩu
- **Tác nhân:** Tất cả nhân viên nội bộ (`manager`, `enroll`, `accountant`, `teacher`, `owner`).
- **Tiền điều kiện:** Tài khoản đã tồn tại, đang hoạt động (không bị khóa thiết lập mật khẩu và nếu là giáo viên thì hồ sơ giáo viên đang ở trạng thái `Đang dạy` — `R.isActiveAccount`).
- **Luồng chính:**
  1. Người dùng nhập tên đăng nhập và mật khẩu tại màn hình Đăng nhập.
  2. Hệ thống kiểm tra trạng thái khóa đăng nhập (`lockout.js`), xác thực thông tin và mở trang **Tổng quan** (hiển thị khối *Việc cần làm hôm nay* phân 3 nhóm **Đào tạo / Học phí / Tuyển sinh** theo vai trò; ẩn với Chủ trung tâm).
  3. Người dùng có thể chọn **Đổi mật khẩu** ở thanh bên bất kỳ lúc nào bằng cách nhập mật khẩu hiện tại và mật khẩu mới.
- **Ngoại lệ:** Nhập sai mật khẩu liên tiếp **5 lần** → hệ thống tự động khóa đăng nhập **5 phút** (có bộ đếm ngược, không bị xóa khi tải lại trang). Tài khoản giáo viên đã chuyển trạng thái `Nghỉ` bị chặn đăng nhập, giữ phiên và mọi thao tác điểm danh/nhập điểm/nhận xét.

---

### UC-02 / UC-05: Tiếp nhận tư vấn, Kiểm tra đầu vào & Chuyển đổi thành học viên
- **Tác nhân:** Nhân viên ghi danh, Quản lý đào tạo (nguồn dữ liệu có thể đến từ Khách qua Cổng tuyển sinh hoặc nhập Excel/CSV).
- **Tiền điều kiện:** Người dùng có quyền `lead`.
- **Luồng chính:**
  1. Nhân viên tạo mới hoặc nhập danh sách khách tư vấn (Lead), phân công người phụ trách theo cơ sở.
  2. Ghi nhận lịch sử liên hệ (Điện thoại, Zalo, Trực tiếp, Email) và đặt lịch hẹn (Tư vấn, Học thử, Kiểm tra đầu vào, Gọi lại).
  3. Khi lịch hẹn kết thúc, nhân viên cập nhật kết quả (`Hoàn thành`, `Không đến`, `Đã hủy`) và lưu kết quả kiểm tra trình độ đầu vào (`A1`–`C1`).
  4. Nhân viên chọn **Chuyển thành học viên**: tạo hồ sơ học viên mới hoặc liên kết với học viên đã có, kế thừa cơ sở và kết quả kiểm tra, sau đó tiến hành ghi danh (`UC-14`).
- **Luồng ngoại lệ:**
  - Trùng giờ lịch hẹn của cùng nhân viên tư vấn (kể cả liên cơ sở) → từ chối lưu.
  - Ghi nhận `Hoàn thành` hoặc `Không đến` trước khi qua giờ kết thúc lịch hẹn cùng ngày → hệ thống chặn.

---

### UC-08 / UC-10: Xếp lịch học & Xác nhận mở lớp
- **Tác nhân:** Quản lý đào tạo (toàn hệ thống hoặc cơ sở).
- **Tiền điều kiện:** Lớp đang ở trạng thái `Nháp` hoặc `Mở đăng ký` (cho `UC-08`); lớp ở trạng thái `Mở đăng ký` (cho `UC-10`).
- **Luồng chính:**
  1. Quản lý chọn phòng học, giáo viên, trợ giảng (nếu có), ngày khai giảng, các thứ trong tuần và khung giờ học (`start`–`end`).
  2. Hệ thống sinh toàn bộ danh sách buổi học theo số buổi của khóa học.
  3. Hệ thống kiểm tra ràng buộc: ngày khai giảng nằm trong đợt đào tạo, sức chứa phòng ≥ sĩ số tối đa lớp, giáo viên/trợ giảng đang dạy và phù hợp lịch rảnh, không trùng phòng/GV/TG/học viên.
  4. Sau khi mở đăng ký và đủ sĩ số học viên **Đã xác nhận** (mặc định ≥ 10 học viên), Quản lý thực hiện **Xác nhận mở lớp** → lớp chuyển sang `Đang học`.
- **Ngoại lệ:**
  - Chưa đủ sĩ số tối thiểu đã đóng ≥ 50% học phí → không cho mở lớp (`BR-01`).
  - Trùng phòng học, trùng giáo viên hoặc vượt sức chứa phòng → báo chi tiết buổi xung đột và hoàn tác giao dịch (`R.atomic`).

---

### UC-11 / UC-12: Đổi lịch 1 buổi, Đổi GV hàng loạt & Dời lịch nghỉ lễ
- **Tác nhân:** Quản lý đào tạo.
- **Tiền điều kiện:** Các buổi cần dời/đổi chưa diễn ra (`!held`) và thuộc lớp `Mở đăng ký` hoặc `Đang học`.
- **Luồng chính:**
  1. **Đổi lịch 1 buổi (`R.rescheduleSession`):** Chọn ngày, khung giờ, phòng học, giáo viên/trợ giảng mới kèm lý do; hệ thống chặn đổi sang ngày/khung giờ đã qua trong ngày (`start < clock()`) hoặc trước buổi đã tổ chức, kiểm tra trùng tài nguyên/học viên và sức chứa phòng.
  2. **Đổi GV / trợ giảng hàng loạt (`R.reassignTeacher`):** Chuyển toàn bộ các buổi chưa diễn ra của lớp `Mở đăng ký` / `Đang học` sang giáo viên/trợ giảng mới (đang dạy, không trùng lịch, có lý do và khác phân công hiện tại).
  3. **Dời lịch nghỉ lễ hàng loạt (`R.bulkShiftPlan` / `R.bulkShift`):** Chọn khoảng ngày nghỉ từ hôm nay trở đi (tối đa 60 ngày) và phạm vi chi nhánh/lớp; hệ thống lập phương án xem trước dời các buổi chưa học sang cuối khóa theo đúng thứ trong tuần, kiểm tra ngày khai giảng mới vẫn thuộc đợt, lưu lịch sử đổi lịch và tự động cập nhật nội dung lịch học bù/nhắc khai giảng liên quan.

---

### UC-13V: Xem Thời khóa biểu (Lịch tuần ma trận)
- **Tác nhân:** Quản lý đào tạo, Nhân viên ghi danh, Giáo viên (xem lịch dạy của mình), Chủ trung tâm (chỉ xem).
- **Luồng chính:**
  1. Người dùng mở **Thời khóa biểu** (giáo viên: **Lịch dạy của tôi**), lọc theo chi nhánh, giáo viên, phòng.
  2. Hệ thống hiển thị **ma trận 3 khung giờ × 7 ngày**: **Sáng** (trước 12:00), **Chiều** (12:00–17:30), **Tối** (từ 17:30). Cột *hôm nay* được làm nổi bật kèm số buổi trong ngày; hàng khung giờ trống cả tuần tự thu gọn.
  3. Mỗi buổi học là một thẻ có **4 trạng thái**: *Đang học* (xanh dương), *Đã dạy* (xanh lá, dấu tick), *Dự kiến mở* (vàng cam, lớp còn Mở đăng ký), *Chưa điểm danh* (đỏ, buổi đã qua nhưng lớp đang học). Rê chuột hiện tooltip đủ thông tin, bấm mã lớp để mở chi tiết lớp.
  4. Tab **Danh sách tuần** (quản lý/ghi danh) và **Danh sách / Ca dạy** (giáo viên); nút *Đến tuần gần nhất* khi tuần đang xem không có buổi nào.
  5. Quản lý có thêm nút **Dời lịch nghỉ lễ** (`UC-12`); giáo viên có nút **Điểm danh** ngay trên thẻ buổi đã đến hạn.

### UC-14: Đăng ký học (Ghi danh) & Tái đăng ký
- **Tác nhân:** Nhân viên ghi danh, Quản lý đào tạo.
- **Tiền điều kiện:** Học viên đang ở trạng thái `Hoạt động`; lớp đang `Mở đăng ký` hoặc `Đang học` (nhưng chưa học quá `lateJoin = 2` buổi).
- **Luồng chính:**
  1. Nhân viên chọn học viên và lớp mục tiêu (hoặc chọn **Đăng ký tiếp** từ một khóa đã `Hoàn thành`).
  2. Hệ thống kiểm tra: lớp còn chỗ (không vượt sĩ số tối đa và sức chứa phòng gồm cả chỗ học bù), học viên chưa đăng ký cùng khóa trong cùng đợt, và không trùng lịch với các lớp/buổi học bù khác của học viên.
  3. Hệ thống tạo bản ghi đăng ký học ở trạng thái `Chờ đóng phí` với học phí theo khóa học.
  4. Nếu học viên chưa đóng đủ ≥ 50% trong **7 ngày** ở lớp chưa khai giảng → hệ thống tự động hủy giữ chỗ và hoàn phần tiền đã đóng vào số dư học viên (`expireHolds`).
- **Ngoại lệ:** Lớp hết chỗ (`BR-02`), trùng lịch học viên (`BR-04`), lớp đã học quá 2 buổi, hoặc học viên đã ngừng hoạt động → từ chối ghi danh.

---

### UC-16 → UC-21: Xử lý Yêu cầu đặc biệt (Bảo lưu, Chuyển lớp, Học bù, Hủy) & Học lại
- **Tác nhân:** Nhân viên ghi danh (tạo yêu cầu, xếp học lại), Quản lý đào tạo (duyệt / từ chối).
- **Quy tắc chung:** Mọi yêu cầu phải ghi lý do; một đăng ký không thể có đồng thời 2 yêu cầu rời lớp (`reserve` / `transfer` / `cancel`) đang `Chờ duyệt`. Chỉ Quản lý đào tạo mới được duyệt/từ chối (`NFR-01`).
- **Chi tiết 4 loại yêu cầu khi được duyệt (`UC-20`):**
  1. **Bảo lưu (`reserve`):** Chỉ áp dụng cho đăng ký `Đã xác nhận` ở lớp `Đang học`, đã học **≤ 50%** số buổi (`BR-05`); hệ thống chặn bảo lưu `0 đ` khi học viên chưa đóng tiền và chưa học buổi nào (yêu cầu hủy đăng ký thay vì bảo lưu). Hệ thống tính tiền bảo lưu = `Đã đóng − Giá trị buổi đã học`, tạo phiếu bảo lưu hạn **3 tháng**, tự hủy các buổi học bù chưa học và **chốt phí các buổi đã học** (`settledFee`). Nếu số đã đóng nhỏ hơn phí buổi đã học (ví dụ sau khi hủy phiếu thu) thì phần chênh lệch vẫn là **công nợ** để Kế toán thu tiếp (phiếu thu gắn `afterExit`); số nợ được ghi vào kết quả duyệt và cảnh báo trước trong hộp thoại tạo yêu cầu bảo lưu. Khi **Học lại (`UC-21`)**, chọn lớp khác cùng khóa (có nút *Học lại* ngay trên màn hình Đơn yêu cầu), tự giữ tỷ lệ giảm học phí cũ và trừ khoản bảo lưu vào đăng ký mới (`BR-06`).
  2. **Chuyển lớp (`transfer`):** Chỉ chuyển giữa các khóa **cùng trình độ** (`BR-07`), lớp đích đáp ứng đủ điều kiện ghi danh. Giữ nguyên tỷ lệ giảm học phí; tiền chuyển sang lớp mới = `Đã đóng − Giá trị buổi đã học ở lớp cũ`; lệch phí đắt hơn thì còn phải đóng thêm, rẻ hơn thì phần dư cộng vào **Số dư học viên** (`BR-08`).
  3. **Học bù (`makeup`):** Áp dụng cho buổi học viên bị `Vắng` hoặc `Nghỉ có phép`, sắp xếp vào buổi tương lai của **lớp khác cùng khóa** đang học (chặn buổi cùng ngày đã qua giờ bắt đầu `start < clock()`), tối đa **2 buổi / đăng ký**, không vượt sức chứa phòng và không trùng lịch học viên (`BR-09`). Chỗ học bù được giữ ngay từ khi tạo đơn; đơn học bù **đã quá ngày mà chưa điểm danh** không còn chiếm chỗ (`R.seatsNeeded` bỏ qua `expiredMakeup`) nên không chặn ghi danh mới dù `syncAuto` chưa chạy.
  4. **Hủy đăng ký (`cancel`):** Chốt học phí theo số buổi đã học (`settledFee`), hoàn phần chênh lệch `Đã đóng − Giá trị buổi đã học` vào **Số dư học viên**; nếu lớp cũ còn công nợ buổi đã học thì vẫn cho phép thu tiếp phần nợ này.

---

### UC-22 / UC-26 / UC-27: Thu học phí, Hủy phiếu thu & Hoàn tiền từ số dư
- **Tác nhân:** Kế toán, Quản lý đào tạo.
- **Luồng chính (`UC-22`):**
  1. Chọn đăng ký còn công nợ (`due > 0`), nhập số tiền (không vượt số còn nợ), chọn hình thức (`Tiền mặt`, `Chuyển khoản`, `Số dư`) và ghi chú.
  2. Hệ thống cấp số phiếu thu tăng dần duy nhất, trừ số dư (nếu thanh toán bằng số dư) và ghi sổ số dư (`ledger`).
  3. Nếu tổng số tiền đã đóng đạt **≥ 50% học phí**, trạng thái đăng ký tự động chuyển từ `Chờ đóng phí` sang `Đã xác nhận` (`FR-10`).
  4. Kế toán có thể **In biên lai A5** (`UC-23`, có đọc số tiền bằng chữ) hoặc lập **Kế hoạch chia đợt đóng** tối đa 12 đợt (`UC-25`).
- **Hủy phiếu thu (`UC-26`):** Bắt buộc nhập lý do; giữ lại lịch sử phiếu đã hủy (`voided = true`), hoàn lại số dư nếu phiếu trước đó dùng số dư; nếu tổng đóng còn lại < 50% thì đăng ký quay về `Chờ đóng phí`. Kế toán bị chặn hủy phiếu của đăng ký đã `Hoàn thành`.
- **Hoàn tiền từ số dư (`UC-27`):** Chi hoàn không vượt số dư hiện có của học viên, tự động phân bổ nguồn theo cơ sở và ghi sổ số dư.

---

### UC-30 / UC-32 / UC-33: Điểm danh, Bảng điểm & Giấy chứng nhận
- **Tác nhân:** Giáo viên (lớp phụ trách), Quản lý đào tạo.
- **Luồng chính:**
  1. **Điểm danh (`UC-30`):** Giáo viên chọn buổi đã/đang diễn ra (không điểm danh buổi tương lai, không điểm danh lớp chưa mở) và ghi nhận trạng thái (`Có mặt`, `Đi muộn`, `Nghỉ có phép` kèm lý do, `Vắng`) cùng điểm BTVN (`0–10`) cho học viên chính thức và học viên học bù. Ký hiệu hiển thị: `✓` có mặt, `M` đi muộn, `P` nghỉ có phép, **`X` vắng**, `B` đã học bù.
  2. **Sửa điểm danh cũ:** Giáo viên được sửa trong vòng **7 ngày**; quá 7 ngày chỉ Quản lý đào tạo được sửa và bắt buộc ghi lý do.
  3. **Bảng điểm & Nhận xét (`UC-31`, `UC-32`):** Nhập điểm tổng và 4 kỹ năng (Nghe, Nói, Đọc, Viết) đầu vào/cuối kỳ, xem độ tiến bộ, viết nhận xét tối đa 600 ký tự và in **Phiếu kết quả học tập A4** cho từng học viên hoặc cả lớp.
  4. **Giấy chứng nhận (`UC-33`):** Quản lý in giấy chứng nhận cho học viên ở trạng thái `Hoàn thành` của lớp đã kết thúc và đạt tỷ lệ chuyên cần **≥ 80%**.

---

### UC-35 / UC-36: Chấm công Giáo viên / Trợ giảng & Bảng thù lao
- **Tác nhân:** Quản lý đào tạo (chấm công & duyệt ca), Kế toán (tổng hợp & chi trả).
- **Luồng chính:**
  1. Quản lý hệ thống thiết lập lịch rảnh và đơn giá thù lao (`Theo ca` hoặc `Theo giờ`) cho giáo viên và trợ giảng trong Danh mục (`UC-38`).
  2. Sau khi buổi học đã diễn ra/điểm danh, Quản lý xác nhận sự có mặt của trợ giảng và duyệt (hoặc từ chối) ca dạy (`confirmSessions`).
  3. Hệ thống tự động khóa đơn giá theo ca đã duyệt và tổng hợp **Bảng thù lao theo tháng** (`payroll`).
  4. Kế toán căn cứ bảng thù lao để ghi nhận khoản chi thực trả trong mục **Thu chi & lãi/lỗ** (`UC-28`).

---

## 6. Bảng tổng hợp Quy tắc nghiệp vụ cốt lõi (Business Rules)

| Mã | Quy tắc nghiệp vụ | Giá trị mặc định (`CFG`) |
| :--- | :--- | :--- |
| **BR-01** | Sĩ số tối thiểu học viên `Đã xác nhận` để mở lớp | `minStudents = 10` |
| **BR-02** | Sĩ số tối đa của lớp (và luôn ≤ sức chứa phòng học) | `maxStudents = 20` |
| **BR-03** | Chống trùng lịch tài nguyên: phòng học, giáo viên, trợ giảng và kiểm tra lịch rảnh | Bắt buộc |
| **BR-04** | Chống trùng lịch học viên giữa các lớp đang học và các buổi học bù | Bắt buộc |
| **BR-05** | Điều kiện bảo lưu: đã xác nhận, lớp đang học, số buổi đã học ≤ tỷ lệ cho phép | `maxReservePct = 50%` |
| **BR-06** | Thời hạn hiệu lực phiếu bảo lưu (tự chuyển `Hết hạn` khi quá hạn) | `reserveMonths = 3` tháng |
| **BR-07** | Chuyển lớp chỉ áp dụng giữa các khóa học **cùng trình độ** (`level`) | Bắt buộc |
| **BR-08** | Quyết toán tài chính khi rời lớp: tiền giữ lại = `Đã đóng − Giá trị buổi đã học` (≥ 0) | Bắt buộc |
| **BR-09** | Học bù ở lớp khác cùng khóa, buổi tương lai, có giới hạn số buổi / đăng ký | `maxMakeup = 2` buổi |
| **BR-10** | Tỷ lệ đóng học phí tối thiểu để xác nhận chỗ | `minPaidPct = 50%` |
| **BR-11** | Hạn giữ chỗ cho đăng ký chưa đóng đủ ở lớp chưa khai giảng | `holdDays = 7` ngày |
| **BR-12** | Giới hạn nhận học viên vào trễ sau khi lớp đã khai giảng | `lateJoin = 2` buổi |
| **BR-13** | Hạn giáo viên tự sửa điểm danh; quá hạn chỉ Quản lý sửa kèm lý do | `attendanceEditDays = 7` ngày |
| **BR-14** | Điều kiện cấp giấy chứng nhận hoàn thành & ngưỡng cảnh báo vắng liên tiếp | Chuyên cần `≥ 80%`, Vắng `≥ 3` buổi |
| **BR-15** | Bảo lưu chốt phí các buổi đã học (`settledFee`); phần chưa đóng vẫn là công nợ thu được sau bảo lưu (`afterExit`) | Bắt buộc |
| **BR-16** | Đơn học bù quá ngày chưa điểm danh không chiếm chỗ khi tính sức chứa (`seatsNeeded`) | Bắt buộc |
| **BR-17** | Hủy lớp chỉ áp dụng trước khai giảng hoặc lớp `Đang học` có `0` buổi đã học & `0` HV xác nhận; cho phép đổi GV hàng loạt cho các buổi chưa dạy | Bắt buộc |
| **BR-18** | Khóa tự động tài khoản giáo viên đã `Nghỉ` (`isActiveAccount`); chặn đổi lịch/học bù vào khung giờ cùng ngày đã bắt đầu (`start < clock()`) | Bắt buộc |

---

## 7. Sơ đồ Cơ sở dữ liệu (Database / ERD) & Từ điển dữ liệu

### 7.1. Kiến trúc lưu trữ dữ liệu

Hệ thống hiện lưu toàn bộ CSDL dưới dạng một JSON Document chuẩn hóa quan hệ trong `localStorage` (kèm sao lưu tự động theo ngày và 10 bản chụp gần nhất), gồm đối tượng `meta` và **20 bảng (collections)**: 15 bảng cốt lõi và 5 bảng mở rộng (`assistants`, `ledger`, `expenses`, `remindLog`, `audit`). Toàn bộ khóa chính, khóa ngoại và ràng buộc toàn vẹn được kiểm định tập trung tại [backup-data.js](../src/lib/backup-data.js) và [rules.js](../src/lib/rules.js), cho phép ánh xạ trực tiếp sang mô hình CSDL quan hệ (SQL Server / PostgreSQL) khi triển khai đa máy.

### 7.2. Sơ đồ ERD tổng quan toàn hệ thống

```mermaid
erDiagram
    BRANCHES ||--o{ ROOMS : "có phòng"
    BRANCHES ||--o{ USERS : "gắn QL cơ sở"
    BRANCHES ||--o{ CLASSES : "mở lớp"
    BRANCHES ||--o{ STUDENTS : "cơ sở gốc"
    BRANCHES ||--o{ LEADS : "tiếp nhận"
    BRANCHES ||--o{ EXPENSES : "chi phí"
    BRANCHES ||--o{ LEDGER : "nguồn số dư"
    BRANCHES ||--o{ AUDIT : "phạm vi nhật ký"

    COURSES ||--o{ CLASSES : "đào tạo"
    COURSES ||--o{ LEADS : "quan tâm"
    TERMS ||--o{ CLASSES : "thuộc đợt"
    TEACHERS ||--o| USERS : "tài khoản GV"
    TEACHERS ||--o{ CLASSES : "phụ trách"
    TEACHERS ||--o{ SESSIONS : "giảng dạy"
    ASSISTANTS ||--o{ CLASSES : "trợ giảng"
    ASSISTANTS ||--o{ SESSIONS : "hỗ trợ buổi"
    ROOMS ||--o{ CLASSES : "phòng mặc định"
    ROOMS ||--o{ SESSIONS : "tổ chức tại"

    CLASSES ||--o{ SESSIONS : "gồm các buổi"
    CLASSES ||--o{ ENROLLMENTS : "có đăng ký"
    STUDENTS ||--o{ ENROLLMENTS : "đăng ký học"
    STUDENTS ||--o{ LEADS : "liên kết từ tư vấn"
    STUDENTS ||--o{ PAYMENTS : "nộp học phí"
    STUDENTS ||--o{ LEDGER : "biến động số dư"
    STUDENTS ||--o{ REQUESTS : "gửi yêu cầu"
    STUDENTS ||--o{ RESERVATIONS : "bảo lưu"
    STUDENTS ||--o{ ATTENDANCE : "điểm danh"

    ENROLLMENTS ||--o{ PAYMENTS : "thu học phí"
    ENROLLMENTS ||--o{ ATTENDANCE : "kết quả buổi học"
    ENROLLMENTS ||--o{ REQUESTS : "yêu cầu học vụ"
    ENROLLMENTS ||--o{ RESERVATIONS : "phiếu bảo lưu"
    SESSIONS ||--o{ ATTENDANCE : "ghi nhận chuyên cần"
    REQUESTS |o--o{ ATTENDANCE : "điểm danh học bù"
    PAYMENTS |o--o{ LEDGER : "đối chiếu trừ số dư"
```

### 7.3. Sơ đồ ERD chi tiết theo cụm bảng

#### Cụm A: Danh mục gốc, Nhân sự, Lớp học & Buổi học

```mermaid
erDiagram
    BRANCHES {
        string id PK
        string code UK
        string name
        string address
        string phone
    }
    ROOMS {
        string id PK
        string branchId FK
        string name
        int capacity
    }
    COURSES {
        string id PK
        string code UK
        string name
        int level
        int fee
        int sessions
        int examMax
        string desc
    }
    TERMS {
        string id PK
        string code UK
        string name
        date start
        date end
    }
    TEACHERS {
        string id PK
        string code UK
        string name
        string phone
        string email
        string specialty
        string status
        string rateUnit
        int rate
        json availability
    }
    ASSISTANTS {
        string id PK
        string code UK
        string name
        string phone
        string status
        string rateUnit
        int rate
        json availability
    }
    USERS {
        string id PK
        string username UK
        string password
        string name
        string role
        string title
        string branchId FK
        string teacherId FK
        boolean pendingSetup
    }
    CLASSES {
        string id PK
        string code UK
        string courseId FK
        string branchId FK
        string termId FK
        string roomId FK
        string teacherId FK
        string assistantId FK
        int maxStudents
        string status
        json weekdays
        string start
        string end
        date startDate
        date endDate
    }
    SESSIONS {
        string id PK
        string classId FK
        int no
        date date
        string start
        string end
        string roomId FK
        string teacherId FK
        string assistantId FK
        boolean held
        boolean assistantPresent
        json confirm
        json history
    }

    BRANCHES ||--o{ ROOMS : "chứa"
    BRANCHES ||--o{ USERS : "phân quyền"
    BRANCHES ||--o{ CLASSES : "quản lý"
    COURSES ||--o{ CLASSES : "chương trình"
    TERMS ||--o{ CLASSES : "đợt học"
    ROOMS ||--o{ CLASSES : "phòng chính"
    ROOMS ||--o{ SESSIONS : "phòng học"
    TEACHERS ||--o| USERS : "đăng nhập"
    TEACHERS ||--o{ CLASSES : "GV chính"
    TEACHERS ||--o{ SESSIONS : "GV đứng lớp"
    ASSISTANTS ||--o{ CLASSES : "TG chính"
    ASSISTANTS ||--o{ SESSIONS : "TG buổi học"
    CLASSES ||--o{ SESSIONS : "sinh lịch"
```

#### Cụm B: Tuyển sinh, Học viên, Ghi danh, Điểm danh & Yêu cầu học vụ

```mermaid
erDiagram
    LEADS {
        string id PK
        string name
        string phone
        string branchId FK
        string courseId FK
        string studentId FK
        string assignedTo
        string source
        string need
        string status
        json placement
        json contacts
        json appointments
        date createdAt
    }
    STUDENTS {
        string id PK
        string code UK
        string name
        date dob
        string phone
        string email
        string level
        string branchId FK
        int balance
        string status
        json placement
    }
    ENROLLMENTS {
        string id PK
        string studentId FK
        string classId FK
        string leadId FK
        string renewedFrom FK
        string transferredFrom FK
        string resumedFrom FK
        int fee
        int listFee
        int settledFee
        string status
        date createdAt
        date confirmedAt
        json discount
        json plan
        number entryScore
        number finalScore
        json entrySkills
        json finalSkills
        json remark
    }
    ATTENDANCE {
        string id PK
        string sessionId FK
        string enrollmentId FK
        string studentId FK
        string makeupReq FK
        string status
        number hw
        string absenceReason
        json history
    }
    REQUESTS {
        string id PK
        string type
        string status
        string studentId FK
        json data
        string reason
        string result
        string createdBy
        date createdAt
        string decidedBy
        date decidedAt
        string note
    }
    RESERVATIONS {
        string id PK
        string studentId FK
        string enrollmentId FK
        string resumedTo FK
        int credit
        date createdAt
        date expires
        string status
    }

    STUDENTS ||--o{ LEADS : "chuyển đổi từ"
    STUDENTS ||--o{ ENROLLMENTS : "tham gia"
    LEADS |o--o{ ENROLLMENTS : "nguồn ghi danh"
    ENROLLMENTS ||--o{ ATTENDANCE : "điểm danh"
    ENROLLMENTS ||--o{ REQUESTS : "yêu cầu xử lý"
    ENROLLMENTS ||--o{ RESERVATIONS : "tạo phiếu bảo lưu"
    REQUESTS |o--o{ ATTENDANCE : "bù buổi vắng"
```

#### Cụm C: Tài chính, Sổ số dư, Nhắc việc & Nhật ký hệ thống

```mermaid
erDiagram
    PAYMENTS {
        string id PK
        string no UK
        string enrollmentId FK
        string studentId FK
        int amount
        string method
        string type
        date date
        string by
        string note
        boolean voided
        string voidReason
        boolean afterExit
    }
    LEDGER {
        string id PK
        string studentId FK
        string branchId FK
        string paymentId FK
        string ref
        date date
        int amount
        string type
        int balanceAfter
        json allocations
        string by
        string note
    }
    EXPENSES {
        string id PK
        date date
        string category
        int amount
        string branchId FK
        string note
        string by
        date createdAt
        boolean voided
        string voidReason
    }
    REMIND_LOG {
        string key PK
        string channel
        string by
        date date
    }
    AUDIT {
        string id PK
        string at
        string by
        string role
        string branchId FK
        string action
        json summary
        json details
    }
    META {
        int receiptSeq
        int version
        int rev
    }

    PAYMENTS |o--o{ LEDGER : "trừ hoặc hoàn số dư"
```

### 7.4. Từ điển dữ liệu tóm tắt (20 bảng & `meta`)

| STT | Bảng (Collection) | Khóa chính | Khóa ngoại chính | Vai trò & ghi chú toàn vẹn |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `branches` | `id` | — | Danh mục cơ sở đào tạo (`code` duy nhất: `CG`, `HD`, `TX`, `LB`). |
| 2 | `rooms` | `id` | `branchId → branches` | Phòng học theo cơ sở; `capacity > 0` chặn vượt sĩ số lớp và chỗ học bù. |
| 3 | `courses` | `id` | — | Khóa học (`level` kiểm soát chuyển lớp cùng trình độ; `sessions`, `fee`, `examMax`). |
| 4 | `terms` | `id` | — | Đợt đào tạo theo quý 3 tháng (`start`–`end`); ngày khai giảng lớp phải thuộc đợt. |
| 5 | `teachers` | `id` | — | Giáo viên, trạng thái dạy, lịch rảnh (`availability`) và định mức thù lao (`compensation: { unit, amount }`). |
| 6 | `assistants` | `id` | — | Trợ giảng, lịch rảnh và định mức thù lao theo ca/giờ. |
| 7 | `users` | `id` | `branchId → branches`, `teacherId → teachers` | Tài khoản nội bộ; `username` duy nhất không phân biệt hoa/thường; luôn giữ ≥ 1 QL toàn hệ thống. |
| 8 | `classes` | `id` | `courseId`, `branchId`, `termId`, `roomId`, `teacherId`, `assistantId` | Lớp học (`code` sinh tự động không trùng); phòng học phải cùng cơ sở với lớp. |
| 9 | `sessions` | `id` | `classId`, `roomId`, `teacherId`, `assistantId` | Từng buổi học của lớp; lưu trạng thái `held`, chấm công `confirm`, hiện diện TG và lịch sử đổi lịch. |
| 10 | `leads` | `id` | `branchId`, `courseId`, `studentId` | Hồ sơ khách tư vấn; nhúng mảng `contacts`, `appointments` và kết quả kiểm tra `placement`. |
| 11 | `students` | `id` | `branchId → branches` | Hồ sơ học viên; `balance ≥ 0` luôn khớp giao dịch mới nhất trong `ledger`. |
| 12 | `enrollments` | `id` | `studentId`, `classId`, `leadId`, `renewedFrom`, `transferredFrom`, `resumedFrom` | Đăng ký học (`settledFee` chốt phí buổi đã học khi hủy / chuyển lớp / bảo lưu); nhúng `discount`, kế hoạch chia đợt `plan`, điểm thi 4 kỹ năng và nhận xét `remark`. |
| 13 | `payments` | `id` | `enrollmentId`, `studentId` | Phiếu thu (`no` duy nhất dạng `PT00001`); hỗ trợ hủy giữ vết (`voided`) và thu nợ lớp cũ hoặc sau bảo lưu (`afterExit`). |
| 14 | `attendance` | `id` | `sessionId`, `enrollmentId`, `studentId`, `makeupReq → requests` | Điểm danh + điểm BTVN (`0–10`) + lịch sử chỉnh sửa `history`; hỗ trợ cả học viên học bù. |
| 15 | `requests` | `id` | `studentId`, `data.enrollmentId`, `data.toClassId`, `data.missedSessionId`, `data.targetSessionId` | Đơn yêu cầu học vụ (`reserve`, `transfer`, `cancel`, `makeup`) và kết quả duyệt/từ chối. |
| 16 | `reservations` | `id` | `studentId`, `enrollmentId`, `resumedTo → enrollments` | Phiếu bảo lưu chứa số tiền giữ lại `credit` và hạn sử dụng `expires` (3 tháng). |
| 17 | `ledger` | `id` | `studentId`, `branchId`, `paymentId → payments` | Sổ cái số dư học viên; nhúng `allocations` theo `branchId`/`termId` để hạch toán hoàn tiền chính xác. |
| 18 | `expenses` | `id` | `branchId → branches` | Khoản chi vận hành (lương, mặt bằng, marketing…) phục vụ báo cáo Lãi/Lỗ (`pnl`). |
| 19 | `remindLog` | `key` | — | Nhật ký đã gửi nhắc phụ huynh (Zalo/SMS), tự cắt giữ tối đa 3.000 bản ghi gần nhất. |
| 20 | `audit` | `id` | `branchId → branches` | Nhật ký thay đổi dữ liệu tự động (`diffDb`), che mật khẩu, tối đa 500 bản ghi gần nhất. |
| — | `meta` | — | — | Siêu dữ liệu hệ thống: bộ đếm số phiếu thu `receiptSeq`, phiên bản cấu trúc `version` và số hiệu cập nhật `rev`. |
