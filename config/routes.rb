Rails.application.routes.draw do
  # For details on the DSL available within this file, see http://guides.rubyonrails.org/routing.html

  get 'users/search', to: 'users#search', as: 'search_users'
  get 'teams/search', to: 'teams#search', as: 'search_teams'
  
  # super basic static homepage text hack
  root :controller => 'homepages', :action => "index", :as => :home

  # Handle non-GET requests to root (malicious traffic like androxgh0st scanners)
  match "/", to: "errors#not_found", via: [:post, :put, :patch, :delete]

  resources :teams, :only => [:new, :create, :edit, :update, :index, :show, :destroy] do
    resources :people, :only => [:new, :create, :edit, :update, :destroy]
    resource :captain, :only => [:update]
    resource :questions, :only => [:show, :create]
  end

  resources :races, :only => [:new, :create, :edit, :update, :index, :show, :destroy] do
    get :registrations
    get :export
    resources :requirements, :only => [:new, :create, :edit, :update, :destroy]
  end

  resources :tiers, :only => [:new, :create, :edit, :update, :destroy]

  # stripe
  resources :charges, :only => [:create] do
    post :refund
  end
  # A refunded payment is reopened by completed requirement id: a mock payment has no charge id.
  post "completed_requirements/:id/reopen", to: "charges#reopen", as: :reopen_completed_requirement

  # mock payments for testing
  post 'mock_payment', to: 'mock_payments#create', as: :mock_payment

  # user accounts
  resources :users, :only => [:new, :create, :edit, :update, :index, :show, :destroy]
  resource :user_session, :only => [:new, :create, :destroy]
  resource :account, :controller => :users

  # password reset
  resources :password_resets, :only => [:new, :create, :edit, :update]

  # sidekiq
  constraints(AdminConstraint.new) do
    mount Sidekiq::Web => '/sidekiq'
  end

  resources :sent_emails, only: [:index]

  #resources :foos, :only => [:index, :new, :create, :show, :edit, :update, :delete]

  # The priority is based upon order of creation: first created -> highest priority.
  # See how all your routes lay out with "rake routes".

  # You can have the root of your site routed with "root"
  # root 'welcome#index'

  # Example of regular route:
  #   get 'products/:id' => 'catalog#view'

  # Example of named route that can be invoked with purchase_url(id: product.id)
  #   get 'products/:id/purchase' => 'catalog#purchase', as: :purchase

  # Example resource route (maps HTTP verbs to controller actions automatically):
  #   resources :products

  # Example resource route with options:
  #   resources :products do
  #     member do
  #       get 'short'
  #       post 'toggle'
  #     end
  #
  #     collection do
  #       get 'sold'
  #     end
  #   end

  # Example resource route with sub-resources:
  #   resources :products do
  #     resources :comments, :sales
  #     resource :seller
  #   end

  # Example resource route with more complex sub-resources:
  #   resources :products do
  #     resources :comments
  #     resources :sales do
  #       get 'recent', on: :collection
  #     end
  #   end

  # Example resource route with concerns:
  #   concern :toggleable do
  #     post 'toggle'
  #   end
  #   resources :posts, concerns: :toggleable
  #   resources :photos, concerns: :toggleable

  # Example resource route within a namespace:
  #   namespace :admin do
  #     # Directs /admin/products/* to Admin::ProductsController
  #     # (app/controllers/admin/products_controller.rb)
  #     resources :products
  #   end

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
        resources :users, only: [:index, :show, :update, :destroy]
        resources :teams, only: [:show]
        resources :sent_emails, only: [:index]
        resources :races, only: [:index, :new, :show, :create, :update, :destroy] do
          get :export, on: :member, defaults: { format: :csv }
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
