# frozen_string_literal: true

FactoryBot.define do
  factory :cartographer_location, class: "Cartographer::Location" do
    sequence(:name) { |n| "Location #{n}" }
    max_capacity { 200 }
    ideal_capacity { 150 }
    street_address { "100 N State St" }
    city { "Chicago" }
    state { "IL" }
    zip { "60602" }
    country { "USA" }
    sequence(:lat) { |n| 41.88 + (n * 0.001) }
    sequence(:lng) { |n| -87.63 - (n * 0.001) }
  end

  factory :cartographer_leg, class: "Cartographer::Leg" do
    association :start, factory: :cartographer_location
    association :finish, factory: :cartographer_location
    distance { 1609.34 }
  end

  factory :cartographer_route_plan, class: "Cartographer::RoutePlan" do
    race
    sequence(:name) { |n| "Plan #{n}" }
    active { false }
    num_stops { 1 }
    min_total_distance { 1.0 }
    max_total_distance { 5.0 }
    min_leg_distance { 0.5 }
    max_leg_distance { 3.0 }
    distance_unit { :mi }
    association :start, factory: :cartographer_location
    association :finish, factory: :cartographer_location

    trait :with_endpoints_in_pool do
      after(:create) do |plan|
        plan.locations << plan.start unless plan.locations.exists?(plan.start_id)
        plan.locations << plan.finish unless plan.locations.exists?(plan.finish_id)
      end
    end

    trait :active do
      active { true }
    end
  end

  factory :cartographer_route_plan_logo, class: "Cartographer::RoutePlanLogo" do
    association :route_plan, factory: :cartographer_route_plan
    filename { "logo.png" }
    content_type { "image/png" }
    data { "#{Cartographer::RoutePlanLogo::PNG_SIGNATURE}fake-png-bytes".b }
  end

  factory :cartographer_race_logo, class: "Cartographer::RaceLogo" do
    race
    filename { "race-logo.png" }
    content_type { "image/png" }
    data { "#{Cartographer::RaceLogo::PNG_SIGNATURE}fake-race-png-bytes".b }
  end

  factory :cartographer_route, class: "Cartographer::Route" do
    association :route_plan, factory: :cartographer_route_plan
    sequence(:name) { |n| "Route #{n}" }
    complete { false }
    selected { false }
    custom { false }
  end

  factory :cartographer_route_map, class: "Cartographer::RouteMap" do
    association :route, factory: :cartographer_route
    content_type { "image/jpeg" }
    digest { Digest::SHA256.hexdigest("sample-map") }
    data { "\xff\xd8\xffsample-jpeg-bytes".b }
    fetched_at { Time.current }
  end

  factory :cartographer_location_image, class: "Cartographer::LocationImage" do
    association :location, factory: :cartographer_location
    kind { "map" }
    status { "available" }
    content_type { "image/png" }
    data { "\x89PNG\r\n\x1a\nsample-map-bytes".b }
    fetched_at { Time.current }
    digest { location.compute_image_digest(kind: kind) || Digest::SHA256.hexdigest("#{kind}-sample") }

    trait :street_view do
      kind { "street_view" }
      content_type { "image/jpeg" }
      data { "\xff\xd8\xffsample-street-view-bytes".b }
    end

    trait :unavailable do
      status { "unavailable" }
      content_type { nil }
      data { nil }
      byte_size { 0 }
    end
  end

  factory :cartographer_legs_route, class: "Cartographer::LegsRoute" do
    association :leg, factory: :cartographer_leg
    association :route, factory: :cartographer_route
  end

  factory :cartographer_team_assignment, class: "Cartographer::TeamAssignment" do
    association :route_plan, factory: :cartographer_route_plan
    team { association :team, race: route_plan.race }
    route { association :cartographer_route, route_plan: route_plan }
  end

  factory :cartographer_job, class: "Cartographer::Job" do
    job_type { "generate_routes" }
    status { "pending" }
    progress { 0 }
    total { 10 }
    metadata { {} }
  end

  factory :cartographer_export, class: "Cartographer::Export" do
    association :route_plan, factory: :cartographer_route_plan
    export_type { "route_pdf" }
    filename { "routes.pdf" }
    content_type { "application/pdf" }
    data { "%PDF-1.4 sample export bytes".b }
    expires_at { Cartographer::Export::DEFAULT_TTL.from_now }
  end
end
