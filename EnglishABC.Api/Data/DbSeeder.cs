using EnglishABC.Api.Models;

namespace EnglishABC.Api.Data;

public static class DbSeeder
{
    public static void Seed(AppDbContext db)
    {
        if (db.Users.Any()) return; // Đã có dữ liệu thì bỏ qua

        // 1. Chi nhánh (Branches)
        var branches = new List<Branch>
        {
            new() { Id = "br1", Code = "CG", Name = "ABC Cầu Giấy", Address = "88 Xuân Thủy, Cầu Giấy, Hà Nội", Phone = "024 3333 0001" },
            new() { Id = "br2", Code = "HD", Name = "ABC Hà Đông", Address = "15 Quang Trung, Hà Đông, Hà Nội", Phone = "024 3333 0002" },
            new() { Id = "br3", Code = "TX", Name = "ABC Thanh Xuân", Address = "120 Nguyễn Trãi, Thanh Xuân, Hà Nội", Phone = "024 3333 0003" },
            new() { Id = "br4", Code = "LB", Name = "ABC Long Biên", Address = "36 Nguyễn Văn Cừ, Long Biên, Hà Nội", Phone = "024 3333 0004" }
        };
        db.Branches.AddRange(branches);

        // 2. Phòng học (Rooms)
        foreach (var b in branches)
        {
            string[] roomNames = ["P101", "P102", "P201"];
            for (int i = 0; i < roomNames.Length; i++)
            {
                db.Rooms.Add(new Room { Id = $"{b.Id}r{i + 1}", BranchId = b.Id, Name = roomNames[i], Capacity = 24 });
            }
        }

        // 3. Khóa học (Courses)
        db.Courses.AddRange(
            new Course { Id = "co1", Code = "KID", Name = "Tiếng Anh thiếu nhi", Level = 0, Fee = 3000000, Sessions = 24, Desc = "Học qua trò chơi, bài hát và dự án nhỏ cho trẻ 6–11 tuổi." },
            new Course { Id = "co2", Code = "A1", Name = "Giao tiếp A1 – Mất gốc", Level = 1, Fee = 3600000, Sessions = 24, Desc = "Xây nền phát âm, từ vựng và mẫu câu giao tiếp hằng ngày." },
            new Course { Id = "co3", Code = "A2", Name = "Giao tiếp A2 – Sơ cấp", Level = 2, Fee = 3900000, Sessions = 24, Desc = "Nói tự tin về công việc, du lịch và đời sống." },
            new Course { Id = "co4", Code = "B1", Name = "Tiếng Anh B1 – Trung cấp", Level = 3, Fee = 4500000, Sessions = 24, Desc = "Phát triển bốn kỹ năng, nền tảng cho chứng chỉ quốc tế." },
            new Course { Id = "co5", Code = "B2", Name = "Tiếng Anh B2 – Trung cao cấp", Level = 4, Fee = 4900000, Sessions = 24, Desc = "Thảo luận, thuyết trình và viết học thuật." },
            new Course { Id = "co6", Code = "IELTS", Name = "IELTS Foundation 5.0", Level = 4, Fee = 6200000, Sessions = 24, Desc = "Luyện thi IELTS bài bản với giáo viên chấm chữa kỹ." }
        );

        // 4. Giáo viên (Teachers)
        var teacherData = new[]
        {
            ("Nguyễn Thu Hà", "Giao tiếp"), ("Trần Minh Quân", "IELTS"), ("Lê Phương Anh", "Thiếu nhi"),
            ("Phạm Đức Long", "Giao tiếp"), ("Hoàng Mai Linh", "IELTS"), ("Vũ Thanh Tùng", "Giao tiếp")
        };
        for (int i = 0; i < teacherData.Length; i++)
        {
            db.Teachers.Add(new Teacher
            {
                Id = $"gv{i + 1}",
                Code = $"GV{(i + 1):D3}",
                Name = teacherData[i].Item1,
                Phone = $"09010000{i + 1}0",
                Email = $"gv{i + 1}@abc.edu.vn",
                Specialty = teacherData[i].Item2,
                Status = "Đang dạy"
            });
        }

        // 5. Tài khoản đăng nhập (Users)
        db.Users.AddRange(
            new User { Id = "u1", Username = "quanly", Password = "123456", Name = "Đỗ Hoài Nam", Role = "manager", Title = "Quản lý đào tạo" },
            new User { Id = "u2", Username = "ghidanh", Password = "123456", Name = "Lê Thảo Vy", Role = "enroll", Title = "Nhân viên ghi danh" },
            new User { Id = "u3", Username = "ketoan", Password = "123456", Name = "Phan Kim Ngân", Role = "accountant", Title = "Kế toán" },
            new User { Id = "u4", Username = "gv1", Password = "123456", Name = "Nguyễn Thu Hà", Role = "teacher", Title = "Giáo viên", TeacherId = "gv1" },
            new User { Id = "u5", Username = "gv2", Password = "123456", Name = "Trần Minh Quân", Role = "teacher", Title = "Giáo viên", TeacherId = "gv2" }
        );

        db.SaveChanges();
    }
}