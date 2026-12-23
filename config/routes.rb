Rails.application.routes.draw do
  # For details on the DSL available within this file, see http://guides.rubyonrails.org/routing.html

  # The racer-facing front door is the SPA; keep the route name for home_url callers
  root to: redirect("/register"), as: :home

  # Handle non-GET requests to root (malicious traffic like androxgh0st scanners)
  match "/", to: "errors#not_found", via: [:post, :put, :patch, :delete]

  # team pages moved to the SPA; old bookmarks and emailed links land there
  get "teams", to: redirect("/register/teams")
  get "teams/new", to: redirect { |_params, req|
    race_id = req.params[:race_id].to_s
    race_id.match?(/\A\d+\z/) ? "/register/races/#{race_id}/teams/new" : "/register"
  }
  get "teams/:id", to: redirect("/register/teams/%{id}"), constraints: { id: /\d+/ }
  get "teams/:id/*rest", to: redirect("/register/teams/%{id}"), constraints: { id: /\d+/ }, format: false

  # race pages moved to the SPA; staff manage races through /api/v1/staff
  get "races/new", to: redirect("/register/staff/races/new")
  get "races/:id/edit", to: redirect("/register/staff/races/%{id}/edit"), constraints: { id: /\d+/ }
  get "races", to: redirect("/register")
  get "races/:id", to: redirect("/register"), constraints: { id: /\d+/ }
  get "races/:race_id/registrations", to: redirect("/register/races/%{race_id}/registrations"), constraints: { race_id: /\d+/ }

  # user accounts moved to the SPA; the staff user and email lists too
  get "users", to: redirect("/register/staff/users")
  get "sent_emails", to: redirect("/register/staff/emails")
  get "users/new", to: redirect("/register/signup")
  get "users/:id", to: redirect("/register/account"), constraints: { id: /\d+/ }
  get "users/:id/edit", to: redirect("/register/account"), constraints: { id: /\d+/ }
  get "account", to: redirect("/register/account")
  get "account/edit", to: redirect("/register/account")
  get "user_session/new", to: redirect("/register/login")
  get "login", to: redirect("/register/login")

  # password reset (the SPA handles it; old emailed links still land there)
  get "password_resets/new", to: redirect("/register/forgot-password")
  get "password_resets/:token/edit", to: redirect("/register/reset-password/%{token}"), constraints: { token: /[A-Za-z0-9_-]+/ }

  # sidekiq
  constraints(AdminConstraint.new) do
    mount Sidekiq::Web => '/sidekiq'
  end

  # JSON API consumed by the React SPA
  namespace :api, defaults: { format: :json } do
    namespace :v1 do
      get "csrf", to: "csrf#show"
      get "me", to: "sessions#show"
      patch "me", to: "accounts#update"
      resource :session, only: [:create, :destroy]
      resources :users, only: [:create]
      resources :password_resets, only: [:create, :show, :update]
      resources :feedback, only: [:create]
      resources :races, only: [:index, :show] do
        resources :registrations, only: [:index]
      end
      resources :teams, only: [:index, :show, :create, :update, :destroy] do
        resources :people, only: [:create, :update, :destroy]
        resource :captain, only: [:update]
        resources :past_racers, only: [:index]
        resource :questions, only: [:show, :update]
        resource :buddy_options, only: [:show]
        resources :payments, only: [:create]
        resource :confirmation, only: [:create]
        resources :mock_payments, only: [:create] if Rails.env.development? || Rails.env.test?
      end
      namespace :staff do
        resources :payments, only: [:index] do
          post :reopen, on: :member
        end
        resources :users, only: [:index, :show, :update, :destroy] do
          resources :bonus_passes, only: [:index, :create]
        end
        resources :bonus_passes, only: [:destroy]
        resources :teams, only: [:show]
        resources :team_deletions, only: [:create]
        resources :sent_emails, only: [:index]
        resources :races, only: [:index, :new, :show, :create, :update, :destroy] do
          get :export, on: :member, defaults: { format: :csv }
          get :progress, on: :member
          resource :logo, only: %i[show update destroy], controller: "race_logos"
          resources :requirements, only: [:index, :create]
        end
        resources :requirements, only: [:show, :update, :destroy] do
          resources :tiers, only: [:create]
        end
        resources :tiers, only: [:update, :destroy]
        post :confirmation_preview, to: "confirmation_previews#create"
        resources :refund_batches, only: [:create, :show] do
          # `retry` is a Ruby keyword, so the action is retry_failed.
          post :retry, on: :member, action: :retry_failed
        end
        namespace :cartographer do
          resource :stats, only: [:show], controller: "stats"
          get :geocode_search, to: "geocode_search#show"
          resources :races, only: [:index] do
            resource :logo, only: %i[show update destroy], controller: "race_logos"
            put "teams/:team_id/bib", to: "team_bibs#update", constraints: { team_id: /\d+/ }
            post "bibs/auto_fill", to: "team_bibs#auto_fill"
            delete "bibs", to: "team_bibs#destroy_all"
          end
          resources :locations, only: [:index, :show, :create, :update, :destroy] do
            member do
              get :map_image
              get :street_view_image
              post :refresh_images
            end
          end
          resources :legs, only: [:index, :destroy]
          resources :jobs, only: [:index, :show]
          get "exports/:id/download", to: "exports#download", constraints: { id: /\d+/ }
          namespace :operations do
            post :geocode
            post :generate_legs
          end
          resources :route_plans, only: [:index, :show, :create, :update, :destroy] do
            member do
              post :duplicate
              post :activate
              post :deactivate
            end
            resource :logo, only: [:show, :update, :destroy], controller: "route_plan_logos"
            resources :routes, only: [:index, :show, :create, :update, :destroy] do
              collection do
                post :bulk_select
                delete :bulk_destroy
                get :export_csv
                post :export_csv
              end
              member do
                get :map_image
              end
            end
            post "operations/generate_routes", to: "route_plan_operations#generate_routes"
            post "operations/rank_routes", to: "route_plan_operations#rank_routes"
            post "operations/auto_select", to: "route_plan_operations#auto_select"
            resources :team_assignments, only: [:index], controller: "team_assignments" do
              collection do
                post :bulk
                post :auto_assign
                delete :clear
                get :export_csv
              end
            end
            put "team_assignments/:team_id", to: "team_assignments#upsert", constraints: { team_id: /\d+/ }
            delete "team_assignments/:team_id", to: "team_assignments#destroy", constraints: { team_id: /\d+/ }
            resources :exports, only: [:index, :create], controller: "exports"
          end
        end
      end
      match "*path", to: "base#route_not_found", via: :all
    end
  end

  # React registration SPA (client-side routing; served by SpaController)
  get "register", to: "spa#index"
  get "register/*path", to: "spa#index"

  # Catch-all route for unmatched paths - returns 404 without raising exception
  # This prevents ActionController::RoutingError from being logged to Rollbar
  # Must be last route in the file
  match "*path", to: "errors#not_found", via: :all
end
