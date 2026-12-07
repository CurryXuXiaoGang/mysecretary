class CreditBalance {
  final int balance;
  final int estimatedReplies;

  CreditBalance({required this.balance, required this.estimatedReplies});

  factory CreditBalance.fromJson(Map<String, dynamic> json) => CreditBalance(
        balance: (json['balance'] as num).toInt(),
        estimatedReplies: (json['estimatedReplies'] as num).toInt(),
      );
}
