using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kooch.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddCancellationPolicyResolverFoundation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CancellationPolicySelection",
                table: "RatePlans",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DefaultCancellationPolicyId",
                table: "Properties",
                type: "int",
                nullable: true);

            migrationBuilder.AlterColumn<int>(
                name: "PropertyId",
                table: "CancellationPolicies",
                type: "int",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.AddCheckConstraint(
                name: "CK_RatePlans_CancellationPolicySelection",
                table: "RatePlans",
                sql: "[CancellationPolicySelection] IS NULL OR ([CancellationPolicySelection] = 1 AND [CancellationPolicyId] IS NULL) OR ([CancellationPolicySelection] = 2 AND [CancellationPolicyId] IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "IX_Properties_DefaultCancellationPolicyId",
                table: "Properties",
                column: "DefaultCancellationPolicyId");

            migrationBuilder.AddForeignKey(
                name: "FK_Properties_CancellationPolicies_DefaultCancellationPolicyId",
                table: "Properties",
                column: "DefaultCancellationPolicyId",
                principalTable: "CancellationPolicies",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // A global policy cannot be assigned to a made-up property during rollback.
            migrationBuilder.Sql("IF EXISTS (SELECT 1 FROM [CancellationPolicies] WHERE [PropertyId] IS NULL) " +
                "THROW 51000, 'Global cancellation policies must be resolved explicitly before rollback.', 1;");
            migrationBuilder.DropForeignKey(
                name: "FK_Properties_CancellationPolicies_DefaultCancellationPolicyId",
                table: "Properties");

            migrationBuilder.DropCheckConstraint(
                name: "CK_RatePlans_CancellationPolicySelection",
                table: "RatePlans");

            migrationBuilder.DropIndex(
                name: "IX_Properties_DefaultCancellationPolicyId",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "CancellationPolicySelection",
                table: "RatePlans");

            migrationBuilder.DropColumn(
                name: "DefaultCancellationPolicyId",
                table: "Properties");

            migrationBuilder.AlterColumn<int>(
                name: "PropertyId",
                table: "CancellationPolicies",
                type: "int",
                nullable: false,
                oldClrType: typeof(int),
                oldType: "int",
                oldNullable: true);
        }
    }
}
