namespace Kooch.Api.Dtos.Wallet;

public sealed record WalletReconciliationOptions(int MaxRowsPerSet = 2000, int MaxFindings = 200);

public enum WalletReconciliationOutcome { NoFindingsInCoveredScope, Findings, Incomplete }
public enum WalletFindingSeverity { Warning, Error }
public enum WalletFindingCertainty { Confirmed, InsufficientEvidence }

public sealed record WalletRecordReference(string Type, int Id);
public sealed record WalletReconciliationFinding(
    string Code, WalletFindingSeverity Severity, WalletFindingCertainty Certainty,
    IReadOnlyList<WalletRecordReference> Records, string Expected, string Actual);

public sealed record WalletReconciliationCoverage(
    bool FoundationComplete, string Isolation, int MaxRowsPerSet, bool FindingsTruncated,
    IReadOnlyList<string> TruncatedSets, IReadOnlyList<string> CheckedAreas,
    IReadOnlyList<string> ExcludedAreas)
{
    public IReadOnlyList<string> Limitations { get; init; } = [];
}

public sealed record WalletReconciliationLot(
    int LotId, decimal? RawBalance, decimal ActiveHoldAmount, decimal ReservedWithdrawalAmount, bool Expired);

public sealed record WalletReconciliationResponse(
    int UserId, string Currency, int? WalletAccountId, DateTime ReferenceUtc,
    WalletReconciliationOutcome Outcome, decimal? RawAccountBalance,
    IReadOnlyList<WalletReconciliationLot> Lots, IReadOnlyList<WalletReconciliationFinding> Findings,
    int ObservedFindingCount, WalletReconciliationCoverage Coverage);
