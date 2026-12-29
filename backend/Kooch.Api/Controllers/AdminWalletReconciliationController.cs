using Kooch.Api.Authentication;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Kooch.Api.Services.Wallet;
using Microsoft.AspNetCore.Mvc;

namespace Kooch.Api.Controllers;

[ApiController]
[AdminAuthorize]
[PermissionAuthorize(PermissionKey.ManagePayments)]
[Route("api/admin/wallet/reconciliation")]
public sealed class AdminWalletReconciliationController(WalletService walletService) : AuthenticatedControllerBase
{
    [HttpGet]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<WalletReconciliationResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<WalletReconciliationResponse>> Get(
        [FromQuery] WalletReconciliationQuery query, CancellationToken cancellationToken)
    {
        // Scalar model binding otherwise silently chooses the first repeated value.
        if (Request.Query.Count != 2 || Request.Query[nameof(query.UserId)].Count != 1 || Request.Query[nameof(query.Currency)].Count != 1)
            throw new ArgumentException("شناسه کاربر و ارز باید هرکدام دقیقاً یک‌بار و به‌صورت صریح ارسال شوند.");

        var result = await walletService.ReconcileAsync(query.UserId, query.Currency,
            cancellationToken: cancellationToken);
        if (result.Coverage.TruncatedSets.Contains("AmbiguousAccountScope"))
            return Conflict(new
            {
                code = "AmbiguousWalletAccount",
                message = "برای کاربر و ارز انتخاب‌شده چند حساب کیف پول یافت شد؛ تطبیق حساب مبهم امکان‌پذیر نیست.",
                reconciliation = result
            });
        return Ok(result);
    }
}
