using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kooch.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddWalletWithdrawalIdempotency : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "IdempotencyKey",
                table: "WalletWithdrawalRequests",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RequestHash",
                table: "WalletWithdrawalRequests",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_WalletWithdrawalRequests_WalletAccountId_CreatedByUserId_IdempotencyKey",
                table: "WalletWithdrawalRequests",
                columns: new[] { "WalletAccountId", "CreatedByUserId", "IdempotencyKey" },
                unique: true,
                filter: "[IdempotencyKey] IS NOT NULL AND [CreatedByUserId] IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "CK_WalletWithdrawalRequests_Idempotency",
                table: "WalletWithdrawalRequests",
                sql: "([IdempotencyKey] IS NULL AND [RequestHash] IS NULL) OR ([IdempotencyKey] IS NOT NULL AND [RequestHash] IS NOT NULL AND [CreatedByUserId] IS NOT NULL AND [CreatedByUserId] > 0)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_WalletWithdrawalRequests_WalletAccountId_CreatedByUserId_IdempotencyKey",
                table: "WalletWithdrawalRequests");

            migrationBuilder.DropCheckConstraint(
                name: "CK_WalletWithdrawalRequests_Idempotency",
                table: "WalletWithdrawalRequests");

            migrationBuilder.DropColumn(
                name: "IdempotencyKey",
                table: "WalletWithdrawalRequests");

            migrationBuilder.DropColumn(
                name: "RequestHash",
                table: "WalletWithdrawalRequests");
        }
    }
}
