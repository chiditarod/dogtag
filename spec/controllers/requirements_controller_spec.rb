# Copyright (C) 2014 Devin Breen
# This file is part of dogtag <https://github.com/chiditarod/dogtag>.
#
# dogtag is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# dogtag is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with dogtag.  If not, see <http://www.gnu.org/licenses/>.
require 'spec_helper'

describe RequirementsController do

  context '[logged out]' do
    describe '#new' do
      it 'redirects to login' do
        get :new, params: { :race_id => -1 }
        expect(response).to redirect_to("/register/login")
      end
    end
    describe '#create' do
      it 'redirects to login' do
        post :create, params: { :race_id => -1 }
        expect(response).to redirect_to("/register/login")
      end
    end
    describe '#edit' do
      it 'redirects to login' do
        get :edit, params: { :race_id => -1, :id => -1 }
        expect(response).to redirect_to("/register/login")
      end
    end
    describe '#update' do
      it 'redirects to login' do
        patch :update, params: { :race_id => -1, :id => 1 }
        expect(response).to redirect_to("/register/login")
      end
    end
  end

  context '[logged in]' do
    let(:req)        { FactoryBot.create :requirement }
    # todo: change this from admin.
    let(:valid_user) { FactoryBot.create :admin_user }

    before do
      activate_authlogic
      login_user! valid_user
    end

    describe '#destroy' do
      context 'on invalid id' do
        before { delete :destroy, params: { :race_id => req.race.id, :id => req.id + 1_000_000 } }
        it 'returns 404' do
          expect(response.status).to eq(404)
        end
      end

      it 'removes a record' do
        req # create db record
        expect do
          delete :destroy, params: { :race_id => req.race.id, :id => req.id }
        end.to change(Requirement, :count).by(-1)
      end

      context 'when a team has paid it' do
        let!(:paid) { FactoryBot.create :payment_requirement_with_tier }

        before do
          CompletedRequirement.create!(team: FactoryBot.create(:team), requirement: paid, user: FactoryBot.create(:user))
          delete :destroy, params: { :race_id => paid.race.id, :id => paid.id }
        end

        it 'keeps the fee and sets the failure flash' do
          expect(Requirement.exists?(paid.id)).to be true
          expect(flash[:error]).to eq(I18n.t('destroy_failed'))
          expect(response).to redirect_to(edit_race_url(paid.race))
        end
      end

      context 'with valid id' do
        before do
          delete :destroy, params: { :race_id => req.race.id, :id => req.id }
        end

        it 'sets flash notice' do
          expect(flash[:notice]).to eq(I18n.t 'delete_success')
        end

        it 'redirects to race#edit' do
          expect(response).to redirect_to(edit_race_url(req.race))
        end
      end
    end

    describe '#update' do
      context 'on invalid id' do
        before { put :update, params: { :race_id => req.race.id, :id => req.id + 1_000_000 } }
        it 'returns 404' do
          expect(response.status).to eq(404)
        end
      end

      context 'with valid patch data' do
        before do
          patch :update, params: { :id => req.id, :race_id => req.race.id, :requirement => {:name => 'new name'} }
        end

        it 'updates the requirement' do
          expect(req.reload.name).to eq('new name')
        end

        it 'sets flash notice' do
          expect(flash[:notice]).to eq(I18n.t 'update_success')
        end

        it 'sets @race (needed by _form.html.haml)' do
          expect(assigns(:race)).to eq(req.race)
        end

        it 'redirects to race#edit' do
          expect(response).to redirect_to(edit_race_url req.race)
        end
      end
    end

    describe '#edit' do
      context 'with invalid id' do
        before do
          get :edit, params: { :race_id => req.race.id, :id => req.id + 1_000_000 }
        end
        it 'responds with 404' do
          expect(response.status).to eq(404)
        end
      end

      context 'with valid user id' do
        before do
          get :edit, params: { :race_id => req.race.id, :id => req.id }
        end
        it 'sets the requirement object' do
          expect(assigns(:requirement)).to eq(req)
        end
        it 'returns 200' do
          expect(response).to be_successful
        end
      end
    end

    describe '#new' do
      let(:req_stub) { Requirement.new }
      before do
        allow(Requirement).to receive(:new).and_return(req_stub)
        get :new, params: { :race_id => req.race.id }
      end

      it 'returns http success' do
        expect(response).to be_successful
      end

      it 'assigns requirement to Requirement.new' do
        expect(assigns(:requirement)).to eq(req_stub)
      end

      it 'sets @race (needed by _form.html.haml)' do
        expect(assigns(:race)).to eq(req.race)
      end
    end

    describe '#create' do
      let (:valid_req_hash) { FactoryBot.attributes_for :requirement2 }

      context 'without valid race' do
        it 'returns 404' do
          post :create, params: { :race_id => 99 }
          expect(response.status).to eq(404)
        end
      end

      context 'without requirement param' do
        it 'returns 400' do
          post :create, params: { :race_id => req.race.id }
          expect(response.status).to eq(400)
        end
      end

      it 'adds a record' do
        req # create db record
        expect do
          post :create, params: { :race_id => req.race.id, :requirement => valid_req_hash }
        end.to change(Requirement, :count).by 1
      end

      it "creates a MockPaymentRequirement when an admin picks the mock type" do
        expect {
          post :create, params: { race_id: req.race.id, requirement: { name: "Cart Deposit", type: "MockPaymentRequirement" } }
        }.to change(MockPaymentRequirement, :count).by(1)
        expect(response).to have_http_status(:redirect)
      end

      context 'upon success' do
        before do
          post :create, params: { :race_id => req.race.id, :requirement => valid_req_hash }
        end

        it 'sets a flash notice' do
          expect(flash[:notice]).to eq(I18n.t 'create_success')
        end

        it 'redirects to race_registration#edit' do
          req = assigns(:requirement)
          expect(response).to redirect_to edit_race_requirement_url(req.race.id, req.id)
        end

        it 'assigns the requirement to their race' do
          expect(assigns(:requirement).race).to eq(req.race)
        end
      end
    end
  end

  context "[logged in as an operator]" do
    let(:race) { FactoryBot.create :race }
    let(:operator) { FactoryBot.create :operator_user }

    before do
      activate_authlogic
      login_user! operator
    end

    it "opens the new-requirement form" do
      get :new, params: { race_id: race.id }
      expect(response).to have_http_status(:ok)
    end

    it "creates a payment requirement and redirects to its edit page" do
      expect {
        post :create, params: { race_id: race.id, requirement: { name: "Cart Deposit", type: "PaymentRequirement" } }
      }.to change(PaymentRequirement, :count).by(1)
      requirement = race.requirements.last
      expect(requirement.name).to eq("Cart Deposit")
      expect(response).to redirect_to(edit_race_requirement_url(race_id: race.id, id: requirement.id))
    end
  end
end
