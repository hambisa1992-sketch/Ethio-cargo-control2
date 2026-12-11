<?php

declare(strict_types=1);

namespace EthioCargo\Domain;

use DateTimeImmutable;
use InvalidArgumentException;

final class AuthorizedFeeCalculator
{
    /**
     * Port of src/lib/domain-logic.ts::calculateAuthorizedFee().
     *
     * Only APPROVED, effective schedules matching the loading region and cargo
     * category are eligible. A demo tariff is always labelled as illustrative.
     *
     * @param array<int, array<string, mixed>> $schedules
     * @return array<string, mixed>
     */
    public static function calculate(
        float $weightKg,
        int $packageCount,
        int $cargoCategoryId,
        int $loadingRegionId,
        array $schedules,
        ?DateTimeImmutable $evaluationDate = null
    ): array {
        if (!is_finite($weightKg) || $weightKg <= 0 || $packageCount < 1) {
            throw new InvalidArgumentException('Positive cargo weight and package count are required.');
        }

        $now = $evaluationDate ?? new DateTimeImmutable('now');
        $eligible = [];

        foreach ($schedules as $index => $schedule) {
            if (($schedule['approval_status'] ?? null) !== 'APPROVED') continue;

            try {
                $from = new DateTimeImmutable((string) ($schedule['effective_from'] ?? ''));
                $toValue = $schedule['effective_to'] ?? null;
                $to = $toValue ? new DateTimeImmutable((string) $toValue) : null;
            } catch (\Throwable) {
                continue;
            }

            if ($now < $from || ($to !== null && $now > $to)) continue;

            $scheduleCategory = $schedule['cargo_category_id'] ?? null;
            $scheduleRegion = $schedule['region_id'] ?? null;
            if ($scheduleCategory !== null && (int) $scheduleCategory !== $cargoCategoryId) continue;
            if ($scheduleRegion !== null && (int) $scheduleRegion !== $loadingRegionId) continue;

            $rate = (float) ($schedule['rate_etb'] ?? 0);
            $score = ($scheduleRegion !== null ? 2 : 0)
                + ($scheduleCategory !== null ? 2 : 0)
                + ($rate > 0 ? 1 : 0);

            $eligible[] = ['row' => $schedule, 'score' => $score, 'index' => $index];
        }

        usort($eligible, static function (array $a, array $b): int {
            $byScore = $b['score'] <=> $a['score'];
            return $byScore !== 0 ? $byScore : ($a['index'] <=> $b['index']);
        });

        $chosen = $eligible[0]['row'] ?? null;
        $method = (string) ($chosen['calculation_method'] ?? 'ZERO_FEE');
        $feeType = (string) ($chosen['fee_type'] ?? '');
        $isDemo = (bool) ($chosen['is_demo'] ?? false);

        if ($chosen === null || $method === 'ZERO_FEE' || $feeType === 'ZERO_FEE_REGIME') {
            return [
                'applicableFeeEtb' => 0.0,
                'feeScheduleId' => $chosen !== null ? (int) $chosen['id'] : null,
                'scheduleCode' => $chosen['code'] ?? null,
                'calculationMethod' => 'ZERO_FEE',
                'noFeeApplicable' => true,
                'isDemoTariff' => $isDemo,
                'legalDisclaimer' => 'No legally mandated government fee is currently active for this shipment. Zero-fee registration applied.',
                'breakdownText' => 'ETB 0.00 (Zero-fee registration — no active compulsory fee)',
            ];
        }

        $rate = (float) ($chosen['rate_etb'] ?? 0);
        $amount = 0.0;
        $breakdown = '';

        switch ($method) {
            case 'PER_KG':
                $amount = $weightKg * $rate;
                $breakdown = number_format($weightKg, 0, '.', ',') . ' kg × ETB ' . number_format($rate, 2, '.', '') . '/kg';
                break;
            case 'PER_QUINTAL':
                $quintals = $weightKg / 100;
                $amount = $quintals * $rate;
                $breakdown = number_format($quintals, 2, '.', '') . ' quintals (' . number_format($weightKg, 0, '.', ',') . ' kg) × ETB ' . number_format($rate, 2, '.', '') . '/100kg';
                break;
            case 'PER_TONNE':
                $tonnes = $weightKg / 1000;
                $amount = $tonnes * $rate;
                $breakdown = number_format($tonnes, 3, '.', '') . ' tonnes × ETB ' . number_format($rate, 2, '.', '') . '/tonne';
                break;
            case 'PER_PACKAGE':
                $amount = $packageCount * $rate;
                $breakdown = $packageCount . ' packages × ETB ' . number_format($rate, 2, '.', '') . '/pkg';
                break;
            case 'FLAT_SHIPMENT':
                $amount = $rate;
                $breakdown = 'Flat authorized tariff ETB ' . number_format($rate, 2, '.', '') . ' per shipment';
                break;
            default:
                $amount = 0.0;
                $breakdown = 'ETB 0.00';
        }

        $rounded = round($amount, 2, PHP_ROUND_HALF_UP);
        $approvalReference = (string) ($chosen['approval_reference'] ?? '');
        $institution = (string) ($chosen['authorized_institution'] ?? '');

        return [
            'applicableFeeEtb' => $rounded,
            'feeScheduleId' => (int) $chosen['id'],
            'scheduleCode' => (string) $chosen['code'],
            'calculationMethod' => $method,
            'noFeeApplicable' => $rounded === 0.0,
            'isDemoTariff' => $isDemo,
            'legalDisclaimer' => $isDemo
                ? 'DEMONSTRATION TARIFF ONLY: Illustrative rate for pilot evaluation. Does not represent an enacted Ethiopian government levy.'
                : 'Authorized under ' . $approvalReference . ' (' . $institution . ').',
            'breakdownText' => $breakdown,
        ];
    }

    private function __construct()
    {
    }
}
