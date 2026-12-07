class CreditPackage {
  final String code;
  final String name;
  final int points;
  final int priceCents;

  const CreditPackage({required this.code, required this.name, required this.points, required this.priceCents});

  factory CreditPackage.fromJson(Map<String, dynamic> json) => CreditPackage(
        code: json['code'] as String,
        name: json['name'] as String,
        points: (json['points'] as num).toInt(),
        priceCents: (json['priceCents'] as num).toInt(),
      );

  double get priceYuan => priceCents / 100;
}
