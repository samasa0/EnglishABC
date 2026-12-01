using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using EnglishABC.Api.Data;
using EnglishABC.Api.Models;

namespace EnglishABC.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class SyncController : ControllerBase
{
    private readonly AppDbContext _db;

    public SyncController(AppDbContext db)
    {
        _db = db;
    }

    // 1. Lấy toàn bộ dữ liệu từ SQL Server trả về cho Frontend
    [HttpGet("db")]
    public async Task<IActionResult> GetFullDb()
    {
        var rawClasses = await _db.Classes.ToListAsync();
        var classes = rawClasses.Select(c => new
        {
            c.Id,
            c.Code,
            c.CourseId,
            c.BranchId,
            c.TermId,
            c.RoomId,
            c.TeacherId,
            weekdays = string.IsNullOrEmpty(c.WeekdaysJson)
                ? Array.Empty<int>()
                : JsonSerializer.Deserialize<int[]>(c.WeekdaysJson),
            c.Start,
            c.End,
            c.StartDate,
            c.Status
        });

        return Ok(new
        {
            meta = new { receiptSeq = await _db.Payments.CountAsync(), version = 1, rev = 1 },
            users = await _db.Users.Select(u => new { u.Id, u.Username, u.Name, u.Role, u.Title, u.TeacherId }).ToListAsync(),
            branches = await _db.Branches.ToListAsync(),
            rooms = await _db.Rooms.ToListAsync(),
            courses = await _db.Courses.ToListAsync(),
            terms = await _db.Terms.ToListAsync(),
            teachers = await _db.Teachers.ToListAsync(),
            students = await _db.Students.ToListAsync(),
            classes,
            sessions = await _db.Sessions.ToListAsync(),
            enrollments = await _db.Enrollments.ToListAsync(),
            payments = await _db.Payments.ToListAsync(),
            attendance = await _db.Attendance.ToListAsync(),
            requests = await _db.Requests.ToListAsync(),
            reservations = await _db.Reservations.ToListAsync(),
            leads = await _db.Leads.ToListAsync(),
            audit = await _db.Audit.OrderByDescending(a => a.At).Take(100).ToListAsync()
        });
    }

    // DTO nhận toàn bộ state từ Frontend gửi lên khi commit()
    public class SyncPayload
    {
        public List<Branch>? Branches { get; set; }
        public List<Room>? Rooms { get; set; }
        public List<Course>? Courses { get; set; }
        public List<Term>? Terms { get; set; }
        public List<Teacher>? Teachers { get; set; }
        public List<Student>? Students { get; set; }
        public List<JsonElement>? Classes { get; set; }
        public List<ClassSession>? Sessions { get; set; }
        public List<Enrollment>? Enrollments { get; set; }
        public List<Payment>? Payments { get; set; }
        public List<Attendance>? Attendance { get; set; }
        public List<RequestItem>? Requests { get; set; }
        public List<Reservation>? Reservations { get; set; }
        public List<Lead>? Leads { get; set; }
        public List<AuditLog>? Audit { get; set; }
    }

    // 2. Đồng bộ dữ liệu từ Frontend lưu xuống SQL Server
    [HttpPost("commit")]
    public async Task<IActionResult> CommitDb([FromBody] SyncPayload payload)
    {
        using var tx = await _db.Database.BeginTransactionAsync();
        try
        {
            await ReplaceTable(_db.Branches, payload.Branches);
            await ReplaceTable(_db.Rooms, payload.Rooms);
            await ReplaceTable(_db.Courses, payload.Courses);
            await ReplaceTable(_db.Terms, payload.Terms);
            await ReplaceTable(_db.Teachers, payload.Teachers);
            await ReplaceTable(_db.Students, payload.Students);
            await ReplaceTable(_db.Sessions, payload.Sessions);
            await ReplaceTable(_db.Enrollments, payload.Enrollments);
            await ReplaceTable(_db.Payments, payload.Payments);
            await ReplaceTable(_db.Attendance, payload.Attendance);
            await ReplaceTable(_db.Requests, payload.Requests);
            await ReplaceTable(_db.Reservations, payload.Reservations);
            await ReplaceTable(_db.Leads, payload.Leads);
            await ReplaceTable(_db.Audit, payload.Audit);

            if (payload.Classes != null)
            {
                _db.Classes.RemoveRange(_db.Classes);
                foreach (var item in payload.Classes)
                {
                    var cls = new SchoolClass
                    {
                        Id = item.GetProperty("id").GetString() ?? "",
                        Code = item.TryGetProperty("code", out var code) ? code.GetString() : null,
                        CourseId = item.GetProperty("courseId").GetString() ?? "",
                        BranchId = item.GetProperty("branchId").GetString() ?? "",
                        TermId = item.GetProperty("termId").GetString() ?? "",
                        RoomId = item.TryGetProperty("roomId", out var r) ? r.GetString() : null,
                        TeacherId = item.TryGetProperty("teacherId", out var t) ? t.GetString() : null,
                        WeekdaysJson = item.TryGetProperty("weekdays", out var w) ? w.GetRawText() : null,
                        Start = item.TryGetProperty("start", out var st) ? st.GetString() : null,
                        End = item.TryGetProperty("end", out var en) ? en.GetString() : null,
                        StartDate = item.TryGetProperty("startDate", out var sd) ? sd.GetString() : null,
                        Status = item.TryGetProperty("status", out var s) ? s.GetString() ?? "Nháp" : "Nháp"
                    };
                    _db.Classes.Add(cls);
                }
            }

            await _db.SaveChangesAsync();
            await tx.CommitAsync();
            return Ok(new { ok = true });
        }
        catch (Exception ex)
        {
            await tx.RollbackAsync();
            return BadRequest(new { message = "Lỗi lưu SQL Server: " + ex.Message });
        }
    }

    private async Task ReplaceTable<T>(DbSet<T> table, List<T>? incoming) where T : class
    {
        if (incoming == null) return;
        table.RemoveRange(table);
        await table.AddRangeAsync(incoming);
    }
}