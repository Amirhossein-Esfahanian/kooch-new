using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kooch.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddReservationCancellationPolicySnapshot : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CancellationFreeDaysSnapshot",
                table: "Reservations",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "CancellationPenaltyPercentageSnapshot",
                table: "Reservations",
                type: "decimal(5,2)",
                precision: 5,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CancellationPolicyCapturedAtUtc",
                table: "Reservations",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CancellationPolicyDescriptionSnapshot",
                table: "Reservations",
                type: "nvarchar(3000)",
                maxLength: 3000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CancellationPolicyNameSnapshot",
                table: "Reservations",
                type: "nvarchar(150)",
                maxLength: 150,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CancellationFreeDaysSnapshot",
                table: "Reservations");

            migrationBuilder.DropColumn(
                name: "CancellationPenaltyPercentageSnapshot",
                table: "Reservations");

            migrationBuilder.DropColumn(
                name: "CancellationPolicyCapturedAtUtc",
                table: "Reservations");

            migrationBuilder.DropColumn(
                name: "CancellationPolicyDescriptionSnapshot",
                table: "Reservations");

            migrationBuilder.DropColumn(
                name: "CancellationPolicyNameSnapshot",
                table: "Reservations");
        }
    }
}
