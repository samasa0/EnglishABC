 # Sơ đồ Hoạt động (Activity Diagram) – Nghiệp vụ cốt lõi DT06 (ABC English)

> Bộ 4 sơ đồ hoạt động (Activity Diagram) minh họa các luồng nghiệp vụ trọng tâm và 3 điểm khó chính của đề tài **DT06 – Quản lý đào tạo trung tâm ngoại ngữ**, đối chiếu trực tiếp với mã nguồn [src/lib/rules.js](../src/lib/rules.js).
> File draw.io tương ứng (4 trang có Swimlane chuẩn UML): [docs/activity-diagrams.drawio](./activity-diagrams.drawio).

---

## 1. Activity 1: Tạo lớp, Xếp lịch chống trùng & Xác nhận mở lớp

*Trọng tâm DT06: Kiểm tra trùng phòng học, giáo viên, trợ giảng, lịch rảnh, sức chứa phòng và điều kiện sĩ số tối thiểu để mở lớp (`BR-01`, `BR-02`, `BR-03`).*

```mermaid
flowchart TD
    START(["Bắt đầu"]) --> A1["Quản lý: Tạo lớp Nháp (Khóa học, Chi nhánh, Đợt 3 tháng, Sĩ số tối đa)"]
    A1 --> A2["Quản lý: Chọn phòng, GV, trợ giảng, ngày khai giảng, các thứ & khung giờ"]
    A2 --> S1["Hệ thống: Sinh danh sách N buổi học theo số buổi khóa học"]
    S1 --> D1{"Ngày khai giảng thuộc đợt & sức chứa phòng >= sĩ số lớp?"}
    D1 -->|"Không"| E1["Báo lỗi & Hoàn tác (R.atomic)"]
    E1 --> A2
    D1 -->|"Có"| D2{"Trùng phòng / GV / trợ giảng / lịch rảnh / học viên?"}
    D2 -->|"Có xung đột"| E2["Liệt kê tối đa 3 buổi trùng & Hoàn tác"]
    E2 --> A2
    D2 -->|"Không trùng"| S2["Lưu lịch học (R.setSchedule, lớp vẫn ở trạng thái Nháp)"]
    S2 --> A2B["Quản lý: Bấm Mở đăng ký (R.openRegistration -> Mở đăng ký)"]
    A2B --> W1["Tiếp nhận ghi danh & thu học phí từ học viên"]
    W1 --> A3["Quản lý: Bấm Xác nhận mở lớp (R.confirmOpen)"]
    A3 --> S2B["Hệ thống: Tự hủy giữ chỗ quá 7 ngày (expireHolds) & kiểm tra lại tài nguyên / GV còn Đang dạy"]
    S2B --> D3{"Số HV Đã xác nhận >= sĩ số tối thiểu (10) & không xung đột?"}
    D3 -->|"Chưa đủ / Xung đột"| E3["Chặn mở lớp (Báo thiếu bao nhiêu HV hoặc buổi trùng)"]
    E3 --> W1
    D3 -->|"Hợp lệ"| S3["Chuyển lớp sang Đang học & cho phép Điểm danh"]
    S3 --> END(["Kết thúc"])
```

---

## 2. Activity 2: Ghi danh, Thu học phí xác nhận chỗ & Hết hạn giữ chỗ 7 ngày

*Trọng tâm DT06: Kiểm tra điều kiện ghi danh chống trùng lịch học viên (`BR-04`), đóng tối thiểu 50% để xác nhận chỗ (`BR-10`), in biên lai A5 và tự động hủy giữ chỗ quá hạn 7 ngày (`BR-11`).*

```mermaid
flowchart TD
    START(["Bắt đầu"]) --> A1["Ghi danh: Chọn Học viên & Lớp (Mở đăng ký / Đang học <= 2 buổi)"]
    A1 --> D1{"HV hoạt động, còn chỗ (tính cả học bù), chưa trùng khóa trong đợt & không trùng lịch HV?"}
    D1 -->|"Vi phạm"| E1["Từ chối ghi danh & thông báo lý do"]
    E1 --> END(["Kết thúc"])
    D1 -->|"Hợp lệ"| S1["Tạo đăng ký (status = Chờ đóng phí, giữ chỗ 7 ngày)"]
    S1 --> D2{"Học viên đóng tiền trong 7 ngày?"}
    D2 -->|"Quá 7 ngày (lớp chưa khai giảng)"| S_EXP["Hệ thống tự động: Hủy đăng ký & hoàn tiền đã đóng vào Số dư (ledger)"]
    S_EXP --> END
    D2 -->|"Đóng học phí"| A2["Kế toán: Nhập số tiền (<= công nợ) & hình thức (Tiền mặt / CK / Số dư)"]
    A2 --> D3{"Thanh toán bằng Số dư?"}
    D3 -->|"Có"| S_BAL["Kiểm tra đủ số dư, trừ số dư & ghi phân bổ ledger"]
    D3 -->|"Không"| S_PAY["Cấp số phiếu thu PTxxxxx & ghi nhận giao dịch"]
    S_BAL --> S_PAY
    S_PAY --> D4{"Tổng đã đóng >= 50% học phí?"}
    D4 -->|"Đạt >= 50%"| S_CONF["Tự động chuyển đăng ký sang Đã xác nhận (tính vào sĩ số mở lớp)"]
    D4 -->|"Chưa đủ 50%"| S_KEEP["Giữ trạng thái Chờ đóng phí"]
    S_CONF --> A3["Tùy chọn: In biên lai học phí khổ A5"]
    S_KEEP --> A3
    A3 --> END
```

---

## 3. Activity 3: Xử lý Yêu cầu đặc biệt (Bảo lưu / Chuyển lớp / Học bù / Hủy đăng ký) & Quyết toán học phí

*Trọng tâm DT06: Phân quyền chỉ Quản lý được duyệt (`NFR-01`), quy tắc bảo lưu ≤ 50% buổi (chặn bảo lưu 0 đ khi chưa học), chuyển lớp cùng trình độ, học bù tối đa 2 buổi (chặn buổi cùng ngày đã qua giờ bắt đầu), hủy đăng ký và quyết toán học phí buổi đã học vào sổ số dư / công nợ (`BR-05` → `BR-09`, `BR-15`, `AUDIT-FIX-2..4`).*

```mermaid
flowchart TD
    START(["Bắt đầu"]) --> A1["Ghi danh: Chọn đăng ký & tạo yêu cầu (Bảo lưu / Chuyển lớp / Học bù / Hủy) kèm lý do"]
    A1 --> S1["Hệ thống: Kiểm tra điều kiện sơ bộ theo loại yêu cầu (R.V)"]
    S1 --> D1{"Đủ điều kiện tạo đơn?"}
    D1 -->|"Không"| E1["Báo lỗi quy tắc nghiệp vụ & không tạo đơn"]
    E1 --> END(["Kết thúc"])
    D1 -->|"Hợp lệ"| S2["Lưu đơn trạng thái Chờ duyệt (nếu Học bù: giữ chỗ ngay)"]
    S2 --> A2["Quản lý cơ sở: Xem xét đơn nội bộ"]
    A2 --> D2{"Quyết định của Quản lý?"}
    D2 -->|"Từ chối"| S_REJ["Nhập lý do từ chối -> Cập nhật Từ chối (nhả chỗ học bù nếu có)"]
    S_REJ --> END
    D2 -->|"Phê duyệt"| S_REVAL["Kiểm tra lại toàn bộ điều kiện tại thời điểm duyệt (R.atomic)"]
    S_REVAL --> D3{"Loại yêu cầu?"}
    D3 -->|"Bảo lưu (<= 50% buổi, chặn 0 đ khi chưa học)"| X_RES["Chốt phí buổi đã học (settledFee), tạo phiếu bảo lưu 3 tháng, hủy học bù chưa học & giữ công nợ nếu đóng thiếu"]
    D3 -->|"Chuyển lớp (cùng trình độ)"| X_TRF["Trừ phí buổi đã học ở lớp cũ, giữ % giảm giá, tạo đăng ký lớp mới & cộng dư vào Số dư / chốt nợ lớp cũ"]
    D3 -->|"Học bù (<= 2 buổi, chặn buổi đã qua giờ bắt đầu)"| X_MK["Xác nhận lịch học bù & thêm HV vào danh sách điểm danh buổi đích"]
    D3 -->|"Hủy đăng ký (UC-19)"| X_CAN["Chốt phí buổi đã học (settledFee), hoàn phần dư vào Số dư (ledger) / giữ công nợ & hủy buổi học bù"]
    X_RES --> S_DONE["Cập nhật đơn Đã duyệt, ghi kết quả & nhật ký Audit"]
    X_TRF --> S_DONE
    X_MK --> S_DONE
    X_CAN --> S_DONE
    S_DONE --> END
```

---

## 4. Activity 4: Dời lịch nghỉ lễ hàng loạt (Thuật toán Greedy First-Fit)

*Trọng tâm DT06: Tự động dời các buổi chưa diễn ra sang cuối khóa, giữ đúng thứ trong tuần và tránh mọi xung đột tài nguyên & học viên (`R._bulkShift`).*

```mermaid
flowchart TD
    START(["Bắt đầu"]) --> A1["Quản lý: Chọn khoảng ngày nghỉ (từ hôm nay trở đi, <= 60 ngày), chi nhánh/lớp & lý do"]
    A1 --> A2["Quản lý: Bấm Xem trước (R.bulkShiftPlan)"]
    A2 --> S1["Hệ thống: Nhân bản CSDL tạm (Dry-run) & lọc các buổi chưa dạy trong khoảng nghỉ"]
    S1 --> S2["Đặt con trỏ cursor = ngày sau buổi cuối cùng còn lại của lớp"]
    S2 --> LOOP["Với mỗi buổi cần dời: duyệt tiến từng ngày (tối đa 200 ngày)"]
    LOOP --> D1{"Ngoài khoảng nghỉ, đúng thứ trong tuần & không trùng phòng/GV/TG/HV?"}
    D1 -->|"Trùng / Không khớp"| LOOP
    D1 -->|"Hợp lệ (First-Fit)"| S3["Chốt ngày mới, đẩy cursor = ngày mới + 1"]
    S3 --> D2{"Còn buổi cần dời?"}
    D2 -->|"Còn"| LOOP
    D2 -->|"Hết"| A3["Hiển thị bảng xem trước (Ngày cũ -> Ngày mới) cho Quản lý"]
    A3 --> D3{"Quản lý xác nhận áp dụng?"}
    D3 -->|"Hủy"| END(["Kết thúc"])
    D3 -->|"Xác nhận"| S4["Thực thi thật (R.atomic), kiểm tra ngày khai giảng thuộc đợt, lưu s.history, đánh lại số buổi & cập nhật học bù"]
    S4 --> END
```
