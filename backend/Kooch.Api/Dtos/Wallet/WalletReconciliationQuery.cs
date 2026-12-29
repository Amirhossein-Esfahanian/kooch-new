using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace Kooch.Api.Dtos.Wallet;

public sealed class WalletReconciliationQuery
{
    [BindRequired, Range(1, int.MaxValue)]
    public int UserId { get; set; }

    [BindRequired, Required]
    public string Currency { get; set; } = string.Empty;
}
