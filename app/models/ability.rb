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
class Ability
  include CanCan::Ability

  # See the wiki for details:
  # https://github.com/CanCanCommunity/cancancan/wiki/Defining-Abilities
  def initialize(user)

    # anonymous
    can [:create], User
    can [:index, :show], Race

    return unless user.present?

    # logged-in user

    # User can create and manage itself
    can [:show, :edit, :update], User, :id => user.id

    can [:index, :create], Team
    can [:index, :show, :edit], Team, user_id: user.id
    can [:update], Team do |team|
      team.user_id == user.id && RegistrationAccess.new(user:, race: team.race, team:).allowed?(:edit_team)
    end

    can [:destroy], Team do |team|
      team.user_id == user.id && team.deletable? && RegistrationAccess.new(user:, race: team.race, team:).allowed?(:delete_team)
    end

    can [:registrations], Race

    can [:create], Person
    can [:show, :edit, :update], Person do |person|
      user.team_ids.include?(person.team.id) && RegistrationAccess.new(user:, race: person.team.race, team: person.team).allowed?(:edit_people)
    end

    # Requirement
    # no user-level access required

    # Tier
    # no user-level access required

    if user.is? :refunder
      can [:index, :search, :show], User
      can [:index, :search, :show], Team
      can [:refund], :charges
      can :read, SuperBonusPass
    end

    if user.is? :operator
      can [:export], Race
      can [:index, :search, :show], User
      can [:index, :search, :show, :edit, :update], [Team, Person]
      can [:destroy], Team, &:deletable?
      can [:index, :show, :edit, :update, :create], [Race, PaymentRequirement, Tier]
      # requirements#new builds a base Requirement (type picked on the form);
      # create still requires a PaymentRequirement subclass.
      can :new, Requirement
      can [:refund, :reopen], :charges
      can :index, SentEmail
      can :manage, SuperBonusPass
    end

    if user.is? :cartographer
      can :manage, :cartographer
    end

    # Admin-only actions have no rule of their own, so only this matches them: :staff_update on User and
    # :force_destroy on Team (Teams::AdminDelete). Never authorize those with :update or :destroy.
    if user.is? :admin
      can :manage, :all
    end
  end
end
