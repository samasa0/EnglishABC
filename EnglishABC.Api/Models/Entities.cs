using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace EnglishABC.Api.Models;

public class User
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty; // manager, enroll, accountant, teacher
    public string Title { get; set; } = string.Empty;
    public string? TeacherId { get; set; }
}

public class Branch
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
}

public class Room
{
    [Key] public string Id { get; set; } = string.Empty;
    public string BranchId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Capacity { get; set; }
}

public class Course
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Level { get; set; }
    [Column(TypeName = "decimal(18,2)")] public decimal Fee { get; set; }
    public int Sessions { get; set; }
    public string Desc { get; set; } = string.Empty;
}

public class Term
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Start { get; set; } = string.Empty; // yyyy-MM-dd
    public string End { get; set; } = string.Empty;
}

public class Teacher
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Specialty { get; set; } = string.Empty;
    public string Status { get; set; } = "Đang dạy";
}

public class Student
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Dob { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Level { get; set; } = string.Empty;
    [Column(TypeName = "decimal(18,2)")] public decimal Balance { get; set; }
    public string Status { get; set; } = "Hoạt động";
}

public class SchoolClass
{
    [Key] public string Id { get; set; } = string.Empty;
    public string? Code { get; set; }
    public string CourseId { get; set; } = string.Empty;
    public string BranchId { get; set; } = string.Empty;
    public string TermId { get; set; } = string.Empty;
    public string? RoomId { get; set; }
    public string? TeacherId { get; set; }
    public string? WeekdaysJson { get; set; } // Lưu mảng [2, 4] dạng JSON string
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? StartDate { get; set; }
    public string Status { get; set; } = "Nháp";
}

public class ClassSession
{
    [Key] public string Id { get; set; } = string.Empty;
    public string ClassId { get; set; } = string.Empty;
    public int No { get; set; }
    public string Date { get; set; } = string.Empty;
    public string Start { get; set; } = string.Empty;
    public string End { get; set; } = string.Empty;
    public string RoomId { get; set; } = string.Empty;
    public string TeacherId { get; set; } = string.Empty;
    public bool Held { get; set; }
}

public class Enrollment
{
    [Key] public string Id { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    public string ClassId { get; set; } = string.Empty;
    [Column(TypeName = "decimal(18,2)")] public decimal Fee { get; set; }
    [Column(TypeName = "decimal(18,2)")] public decimal Paid { get; set; }
    public string Status { get; set; } = string.Empty;
    public string? HoldUntil { get; set; }
    public string CreatedAt { get; set; } = string.Empty;
}

public class Payment
{
    [Key] public string Id { get; set; } = string.Empty;
    public string? ReceiptNo { get; set; }
    public string EnrollmentId { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    [Column(TypeName = "decimal(18,2)")] public decimal Amount { get; set; }
    public string Method { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
    public string? CreatedBy { get; set; }
}

public class Attendance
{
    [Key] public string Id { get; set; } = string.Empty;
    public string SessionId { get; set; } = string.Empty;
    public string EnrollmentId { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty; // Có mặt, Vắng...
}

public class RequestItem
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Type { get; set; } = string.Empty; // transfer, reserve, refund...
    public string EnrollmentId { get; set; } = string.Empty;
    public string? ToClassId { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string Status { get; set; } = "Chờ duyệt";
    public string CreatedAt { get; set; } = string.Empty;
    public string? CreatedBy { get; set; }
}

public class Reservation
{
    [Key] public string Id { get; set; } = string.Empty;
    public string StudentId { get; set; } = string.Empty;
    public string EnrollmentId { get; set; } = string.Empty;
    [Column(TypeName = "decimal(18,2)")] public decimal Amount { get; set; }
    public string ExpiresAt { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
}

public class Lead
{
    [Key] public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string Course { get; set; } = string.Empty;
    public string Note { get; set; } = string.Empty;
    public string Status { get; set; } = "Mới";
    public string CreatedAt { get; set; } = string.Empty;
}

public class AuditLog
{
    [Key] public string Id { get; set; } = string.Empty;
    public string At { get; set; } = string.Empty;
    public string By { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Detail { get; set; } = string.Empty;
}