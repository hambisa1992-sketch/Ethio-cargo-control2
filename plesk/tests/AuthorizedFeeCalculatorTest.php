<?php

declare(strict_types=1);

use EthioCargo\Domain\AuthorizedFeeCalculator;

require dirname(__DIR__) . '/vendor/autoload.php';

function feeExpect(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
}

$now = new DateTimeImmutable('2026-12-11 12:00:00');
$base = [
    'approval_status' => 'APPROVED',
    'effective_from' => '2026-01-01 00:00:00',
    'effective_to' => null,
    'cargo_category_id' => null,
    'region_id' => null,
    'fee_type' => 'GOV_REGISTRATION_FEE',
    'calculation_method' => 'PER_KG',
    'rate_etb' => '0.50',
    'is_demo' => false,
    'approval_reference' => 'AUTH-001',
    'authorized_institution' => 'Authorized Institution',
];

$fee = AuthorizedFeeCalculator::calculate(200, 2, 10, 4, [
    array_replace($base, ['id' => 1, 'code' => 'NATIONAL']),
    array_replace($base, ['id' => 2, 'code' => 'UNAPPROVED', 'approval_status' => 'DRAFT', 'rate_etb' => '99.00']),
], $now);
feeExpect($fee['applicableFeeEtb'] === 100.0, 'approved per-kg schedule calculates amount');
feeExpect($fee['feeScheduleId'] === 1, 'unapproved schedule is ignored');
feeExpect($fee['noFeeApplicable'] === false, 'non-zero authorized fee is not zero-fee');

$regional = $base;
$regional['id'] = 3;
$regional['code'] = 'REGIONAL-CATEGORY';
$regional['region_id'] = 4;
$regional['cargo_category_id'] = 10;
$regional['rate_etb'] = '0.75';
$fee = AuthorizedFeeCalculator::calculate(200, 2, 10, 4, [array_replace($base, ['id' => 1, 'code' => 'NATIONAL']), $regional], $now);
feeExpect($fee['feeScheduleId'] === 3, 'more specific region and category schedule takes priority');
feeExpect($fee['applicableFeeEtb'] === 150.0, 'specific schedule rate is applied');

$zero = $base;
$zero['id'] = 4;
$zero['code'] = 'ZERO';
$zero['calculation_method'] = 'ZERO_FEE';
$zero['rate_etb'] = '0.00';
$fee = AuthorizedFeeCalculator::calculate(200, 2, 10, 4, [$zero], $now);
feeExpect($fee['noFeeApplicable'] === true && $fee['applicableFeeEtb'] === 0.0, 'approved zero-fee regime returns explicit zero fee');

$expired = $base;
$expired['id'] = 5;
$expired['effective_to'] = '2026-12-10 23:59:59';
$fee = AuthorizedFeeCalculator::calculate(200, 2, 10, 4, [$expired], $now);
feeExpect($fee['noFeeApplicable'] === true && $fee['feeScheduleId'] === null, 'expired schedule is ignored');

$demo = $base;
$demo['id'] = 6;
$demo['is_demo'] = true;
$fee = AuthorizedFeeCalculator::calculate(200, 2, 10, 4, [$demo], $now);
feeExpect(str_starts_with($fee['legalDisclaimer'], 'DEMONSTRATION TARIFF ONLY'), 'demo tariff carries explicit legal disclaimer');

fwrite(STDOUT, "PASS: authorized fee calculator assertions completed.\n");
