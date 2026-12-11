# frozen_string_literal: true

FactoryBot.define do
  factory :super_bonus_pass do
    user
    race
    association :granted_by, factory: :operator_user

    trait :reserved do
      team { association(:team, user:, race:) }
      reserved_at { Time.zone.now }
    end

    trait :used do
      reserved
      used_at { Time.zone.now }
    end

    trait :revoked do
      revoked_at { Time.zone.now }
      association :revoked_by, factory: :operator_user
    end
  end
end
