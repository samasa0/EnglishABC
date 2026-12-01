using Microsoft.EntityFrameworkCore;
using EnglishABC.Api.Models;

namespace EnglishABC.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Branch> Branches => Set<Branch>();
    public DbSet<Room> Rooms => Set<Room>();
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<Term> Terms => Set<Term>();
    public DbSet<Teacher> Teachers => Set<Teacher>();
    public DbSet<Student> Students => Set<Student>();
    public DbSet<SchoolClass> Classes => Set<SchoolClass>();
    public DbSet<ClassSession> Sessions => Set<ClassSession>();
    public DbSet<Enrollment> Enrollments => Set<Enrollment>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Attendance> Attendance => Set<Attendance>();
    public DbSet<RequestItem> Requests => Set<RequestItem>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<AuditLog> Audit => Set<AuditLog>();
}